import { createHash, randomUUID } from "node:crypto";
import { Prisma, type BookingStatus } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, conflict, requireFound } from "@/lib/api/errors";
import { type Actor } from "@/lib/auth/session";
import { dateString, datesBetween, type BookingInput } from "@/lib/validations/business";
import { holdItem, lockRestaurant, lockRoom, lockTicket } from "./inventory.service";
import { transaction, type Tx } from "./transaction";
import { serviceInstant, withBookingPolicy } from "@/lib/booking-policy";
import { enqueueRefund } from "./refund-outbox";

const include = { items: { include: { reservation: true } }, history: { orderBy: { id: "asc" } }, payments: true } satisfies Prisma.bookingsInclude;
export async function lockedBooking(tx: Tx, actor: Actor, id: number) {
  await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id} FOR UPDATE`;
  const booking = requireFound(await tx.bookings.findUnique({ where: { id }, include }));
  if (actor.role !== "ADMIN" && booking.user_id !== actor.id) throw new ApiError(403, "FORBIDDEN", "Không có quyền truy cập đơn này");
  return booking;
}
export function createBooking(actor: Actor, input: BookingInput, key: string | null) {
  if (!key || !/^[A-Za-z0-9_-]{8,100}$/.test(key)) throw new ApiError(400, "INVALID_INPUT", "Cần header Idempotency-Key từ 8–100 ký tự chữ/số/_/-");
  const requestHash = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  return transaction(async tx => {
    // Serialize this user's requests, including concurrent first uses of a key.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${actor.id} FOR UPDATE`;
    const user = requireFound(await tx.users.findUnique({ where: { id: actor.id } }));
    if (user.status !== "ACTIVE") throw new ApiError(403, "FORBIDDEN", "Tài khoản đã bị vô hiệu hóa");
    const previous = await tx.bookings.findUnique({ where: { user_id_idempotency_key: { user_id: actor.id, idempotency_key: key } }, include });
    if (previous) {
      if (previous.request_hash !== requestHash) conflict("Idempotency-Key đã được dùng với nội dung khác");
      return withBookingPolicy(previous);
    }
    const booking = await tx.bookings.create({ data: { booking_code: "TM-" + randomUUID(), user_id: actor.id, idempotency_key: key, request_hash: requestHash, total_amount: "0", contact_name: input.contactName, contact_email: input.contactEmail, contact_phone: input.contactPhone } });
    let amount = new Prisma.Decimal(0);
    const items = [...input.items].sort((a, b) => {
      const ak = a.serviceType + ":" + a.placeId + ":" + (a.serviceType === "HOTEL" ? a.roomTypeId : a.serviceType === "ATTRACTION" ? a.ticketTypeId : a.tableId);
      const bk = b.serviceType + ":" + b.placeId + ":" + (b.serviceType === "HOTEL" ? b.roomTypeId : b.serviceType === "ATTRACTION" ? b.ticketTypeId : b.tableId);
      return ak.localeCompare(bk);
    });
    for (const item of items) {
      const held = await holdItem(tx, item);
      const created = await tx.booking_items.create({ data: { ...held.data, booking_id: booking.id } });
      if (held.reservation) await tx.restaurant_reservations.create({ data: { ...held.reservation, booking_item_id: created.id } });
      amount = amount.plus(created.subtotal);
    }
    if (amount.gt("999999999999.99")) conflict("Tổng tiền vượt giới hạn");
    if (input.expectedTotal !== undefined && !amount.eq(input.expectedTotal)) throw new ApiError(409, "PRICE_CHANGED", "Tổng tiền đã thay đổi. Vui lòng kiểm tra lại giá và xác nhận báo giá mới trước khi đặt.");
    await tx.bookings.update({ where: { id: booking.id }, data: { total_amount: amount } });
    await tx.booking_status_history.create({ data: { booking_id: booking.id, new_status: "PENDING", changed_by: actor.id, note: "Giữ tồn kho khi tạo đơn" } });
    return withBookingPolicy(await tx.bookings.findUniqueOrThrow({ where: { id: booking.id }, include }));
  });
}
export async function getBooking(actor: Actor, id: number) {
  const booking = requireFound(await prisma.bookings.findUnique({ where: { id }, include }));
  if (booking.user_id !== actor.id && actor.role !== "ADMIN") throw new ApiError(403, "FORBIDDEN", "Không có quyền truy cập đơn này");
  return withBookingPolicy(booking);
}
export function listBookings(actor: Actor, skip: number, take: number, admin = false) {
  const where = admin ? {} : { user_id: actor.id };
  return prisma.$transaction(async tx => ({ data: (await tx.bookings.findMany({ where, include: { items: { include: { reservation: true } }, payments: true }, orderBy: { id: "desc" }, skip, take })).map(booking => withBookingPolicy(booking)), total: await tx.bookings.count({ where }) }), { isolationLevel: "RepeatableRead" });
}
export function changeBookingStatus(actor: Actor, id: number, status: BookingStatus, note = "Người dùng hủy đơn") {
  if (actor.role !== "ADMIN" && status !== "CANCELLED") throw new ApiError(403, "FORBIDDEN", "Chỉ Admin được đổi trạng thái");
  return transaction(async tx => {
    const booking = await lockedBooking(tx, actor, id);
    if (booking.status === status) return withBookingPolicy(booking);
    const allowed: Record<BookingStatus, BookingStatus[]> = { PENDING: ["CONFIRMED", "CANCELLED"], CONFIRMED: ["CANCELLED", "COMPLETED"], CANCELLED: [], COMPLETED: [] };
    if (!allowed[booking.status].includes(status)) conflict("Chuyển trạng thái không hợp lệ");
    if (status === "CANCELLED") {
      if (!withBookingPolicy(booking).cancellation.canCancel) conflict("Chỉ hủy trước ngày/giờ bắt đầu dịch vụ");
      for (const item of booking.items) {
        if (item.service_type === "HOTEL" && item.room_type_id) {
          await lockRoom(tx, item.room_type_id);
          for (const date of datesBetween(dateString(item.start_date), dateString(item.end_date))) {
            const changed = await tx.room_inventory.updateMany({ where: { room_type_id: item.room_type_id, inventory_date: date, reserved_rooms: { gte: item.quantity } }, data: { reserved_rooms: { decrement: item.quantity } } });
            if (changed.count !== 1) conflict("Tồn phòng không nhất quán, cần Admin kiểm tra");
          }
        } else if (item.service_type === "ATTRACTION" && item.ticket_type_id) {
          await lockTicket(tx, item.ticket_type_id);
          const changed = await tx.ticket_inventory.updateMany({ where: { ticket_type_id: item.ticket_type_id, inventory_date: item.start_date, reserved_quantity: { gte: item.quantity } }, data: { reserved_quantity: { decrement: item.quantity } } });
          if (changed.count !== 1) conflict("Tồn vé không nhất quán, cần Admin kiểm tra");
        } else if (item.reservation) {
          await lockRestaurant(tx, item.place_id);
          await tx.restaurant_reservations.update({ where: { id: item.reservation.id }, data: { status: "CANCELLED" } });
        }
      }
      const payment = booking.payments[0];
      if (payment?.status === "PAID") await enqueueRefund(tx, payment.id);
      if (payment?.status === "PENDING") {
        await tx.payments.update({ where: { id: payment.id }, data: { status: "FAILED" } });
        await tx.payment_status_history.create({ data: { payment_id: payment.id, old_status: "PENDING", new_status: "FAILED", changed_by: actor.id, note: "Đơn đã hủy trước khi thu tiền" } });
      }
      // PAID remains PAID until an Admin explicitly records the actual refund.
    }
    if (status === "COMPLETED") {
      if (booking.items.some(i => serviceInstant(i.end_date, i.reservation?.end_minute ?? (i.service_type === "HOTEL" ? 0 : 1440)) > Date.now())) conflict("Chưa kết thúc thời gian sử dụng dịch vụ");
      if (booking.total_amount.gt(0) && !booking.payments.some(p => p.status === "PAID")) conflict("Phải xác nhận thu đủ tiền trước khi hoàn tất đơn");
      await tx.restaurant_reservations.updateMany({ where: { item: { booking_id: id }, status: "ACTIVE" }, data: { status: "COMPLETED" } });
    }
    await tx.bookings.update({ where: { id }, data: { status } });
    await tx.booking_status_history.create({ data: { booking_id: id, old_status: booking.status, new_status: status, changed_by: actor.id, note } });
    return withBookingPolicy(await tx.bookings.findUniqueOrThrow({ where: { id }, include }));
  });
}
