import { createHash } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, conflict, requireFound } from "@/lib/api/errors";
import { datesBetween, dbDate, dateString, futureDate, type BookingInput, hotelQuery, restaurantQuery, ticketQuery } from "@/lib/validations/business";
import { applyMemberDiscountDecimalString, MEMBER_DISCOUNT_PERCENT } from "@/lib/member-discount";
import { z } from "zod";
import { transaction, type Tx } from "./transaction";

type Item = BookingInput["items"][number];
const quoteToken = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
function checkQuote(expected: string | undefined, current: string | null) {
  if (expected !== undefined && expected !== current) throw new ApiError(409, "PRICE_CHANGED", "Giá đã thay đổi. Vui lòng kiểm tra lại giá và xác nhận báo giá mới trước khi đặt.");
}
const unavailableMessages: Record<string, string> = {
  MISSING_RATE: "Chưa mở bán đủ giá cho toàn bộ ngày lưu trú.",
  MISSING_INVENTORY: "Chưa mở bán tồn cho ngày đã chọn.",
  INSUFFICIENT_INVENTORY: "Không còn đủ chỗ cho số lượng đã chọn.",
  MISSING_CAPACITY: "Chưa có đủ thông tin sức chứa phòng để xác nhận số khách.",
  CAPACITY_EXCEEDED: "Số khách vượt sức chứa của lựa chọn này.",
  MISSING_SCHEDULE: "Chưa có lịch đặt bàn cho ngày đã chọn.",
  OUTSIDE_SCHEDULE: "Giờ đặt hoặc thời lượng sử dụng nằm ngoài lịch nhận đặt bàn.",
  TIME_CONFLICT: "Bàn đã có lịch đặt trùng khoảng giờ này.",
  INACTIVE: "Lựa chọn này hiện chưa mở đặt.",
  UNSUPPORTED_CURRENCY: "Loại vé chưa có giá bằng VND để đặt.",
};
const unavailableMessage = (reason: string | null) => unavailableMessages[reason ?? ""] ?? "Lựa chọn không còn khả dụng. Vui lòng kiểm tra lại.";
export async function lockRoom(tx: Tx, id: number) {
  await tx.$queryRaw`SELECT id FROM room_types WHERE id = ${id} FOR UPDATE`;
  return requireFound(await tx.room_types.findUnique({ where: { id } }));
}
export async function lockTicket(tx: Tx, id: number) {
  await tx.$queryRaw`SELECT id FROM ticket_types WHERE id = ${id} FOR UPDATE`;
  return requireFound(await tx.ticket_types.findUnique({ where: { id } }));
}
export async function lockRestaurant(tx: Tx, id: number) {
  await tx.$queryRaw`SELECT place_id FROM restaurant_details WHERE place_id = ${id} FOR UPDATE`;
  return requireFound(await tx.restaurant_details.findUnique({ where: { place_id: id } }));
}
export async function hotelQuote(tx: Tx, roomId: number, checkIn: string, checkOut: string, quantity: number, adults?: number, children?: number, isMember = false) {
  futureDate(checkIn);
  const dates = datesBetween(checkIn, checkOut);
  const room = requireFound(await tx.room_types.findUnique({ where: { id: roomId } }));
  const [rates, inventory] = await Promise.all([
    tx.room_rates.findMany({ where: { room_type_id: roomId, rate_date: { in: dates } }, orderBy: { rate_date: "asc" } }),
    tx.room_inventory.findMany({ where: { room_type_id: roomId, inventory_date: { in: dates } }, orderBy: { inventory_date: "asc" } }),
  ]);
  const validRates = rates.length === dates.length && rates.every(r => r.currency === "VND" && r.price.gte(0));
  const hasInventory = inventory.length === dates.length;
  const enough = hasInventory && inventory.every(r => r.total_rooms - r.reserved_rooms >= quantity);
  const guestsProvided = adults !== undefined;
  const capacityKnown = !guestsProvided || (room.max_adults !== null && (!(children ?? 0) || room.max_children !== null));
  const capacityFits = !guestsProvided || (capacityKnown && adults <= room.max_adults! * quantity && (children ?? 0) <= (room.max_children ?? 0) * quantity);
  const baseUnit = validRates ? rates.reduce((sum, rate) => sum.plus(rate.price), new Prisma.Decimal(0)) : null;
  const baseTotal = baseUnit?.mul(quantity) ?? null;
  const unit = baseUnit ? new Prisma.Decimal(applyMemberDiscountDecimalString(baseUnit.toFixed(2), isMember)) : null;
  const totalAmount = baseTotal ? new Prisma.Decimal(applyMemberDiscountDecimalString(baseTotal.toFixed(2), isMember)) : null;
  const token = validRates
    ? quoteToken({
        serviceType: "HOTEL",
        roomId,
        checkIn,
        checkOut,
        rates: rates.map(r => [dateString(r.rate_date), r.price.toFixed(2), r.currency]),
      })
    : null;
  return { room, dates, inventory, rates, available: validRates && enough && capacityFits,
    reason: !validRates ? "MISSING_RATE" : !hasInventory ? "MISSING_INVENTORY" : !enough ? "INSUFFICIENT_INVENTORY" : !capacityKnown ? "MISSING_CAPACITY" : !capacityFits ? "CAPACITY_EXCEEDED" : null,
    availableRooms: hasInventory ? Math.min(...inventory.map(r => r.total_rooms - r.reserved_rooms)) : null,
    quoteToken: token,
    unitPrice: unit, totalAmount, originalTotalAmount: baseTotal, discountPercent: isMember ? MEMBER_DISCOUNT_PERCENT : 0, currency: "VND" };
}
export async function restaurantQuote(tx: Tx, restaurantId: number, tableId: number, day: string, start: number, end: number, guests: number) {
  futureDate(day, start);
  if (start >= end) conflict("Giờ kết thúc phải sau giờ bắt đầu");
  const table = requireFound(await tx.restaurant_tables.findUnique({ where: { id: tableId } }));
  if (table.restaurant_id !== restaurantId) conflict("Bàn không thuộc nhà hàng");
  const date = dbDate(day);
  const schedule = await tx.restaurant_schedules.findUnique({ where: { restaurant_id_weekday: { restaurant_id: restaurantId, weekday: date.getUTCDay() } } });
  const occupied = await tx.restaurant_reservations.count({ where: { table_id: tableId, reservation_date: date, status: "ACTIVE", start_minute: { lt: end }, end_minute: { gt: start } } });
  const validHours = schedule && start >= schedule.open_minute && end <= schedule.close_minute && end - start <= schedule.max_duration;
  return { table, available: table.status === "ACTIVE" && table.capacity >= guests && !!validHours && occupied === 0,
    reason: table.status !== "ACTIVE" ? "INACTIVE" : table.capacity < guests ? "CAPACITY_EXCEEDED" : !schedule ? "MISSING_SCHEDULE" : !validHours ? "OUTSIDE_SCHEDULE" : occupied ? "TIME_CONFLICT" : null,
    quoteToken: quoteToken({ serviceType: "RESTAURANT", restaurantId, tableId, day, start, end, guests, policy: "NO_PREPAYMENT", price: "0.00", currency: "VND" }),
    schedule, date, start, end, guests };
}
export async function ticketQuote(tx: Tx, ticketId: number, day: string, quantity: number, isMember = false) {
  futureDate(day);
  const ticket = requireFound(await tx.ticket_types.findUnique({ where: { id: ticketId } }));
  const inventory = await tx.ticket_inventory.findUnique({ where: { ticket_type_id_inventory_date: { ticket_type_id: ticketId, inventory_date: dbDate(day) } } });
  const available = ticket.status === "ACTIVE" && ticket.currency === "VND" && !!inventory && inventory.total_quantity - inventory.reserved_quantity >= quantity;
  const baseTotal = ticket.price.mul(quantity);
  const unitPrice = new Prisma.Decimal(applyMemberDiscountDecimalString(ticket.price.toFixed(2), isMember));
  const totalAmount = new Prisma.Decimal(applyMemberDiscountDecimalString(baseTotal.toFixed(2), isMember));
  return { ticket, inventory, available,
    reason: ticket.status !== "ACTIVE" ? "INACTIVE" : ticket.currency !== "VND" ? "UNSUPPORTED_CURRENCY" : !inventory ? "MISSING_INVENTORY" : !available ? "INSUFFICIENT_INVENTORY" : null,
    quoteToken: quoteToken({ serviceType: "ATTRACTION", ticketId, day, quantity, price: ticket.price.toFixed(2), currency: ticket.currency }),
    unitPrice, totalAmount, originalTotalAmount: baseTotal, discountPercent: isMember ? MEMBER_DISCOUNT_PERCENT : 0, currency: ticket.currency };
}

export async function holdItem(tx: Tx, input: Item): Promise<{ data: Prisma.booking_itemsUncheckedCreateWithoutBookingInput; reservation?: { table_id: number; reservation_date: Date; start_minute: number; end_minute: number; guest_count: number } }> {
  const place = requireFound(await tx.places.findUnique({ where: { id: input.placeId }, select: { id: true, kind: true, name: true } }));
  if (place.kind !== input.serviceType) conflict("Địa điểm không đúng loại dịch vụ");
  if (input.serviceType === "HOTEL") {
    const room = await lockRoom(tx, input.roomTypeId);
    if (room.hotel_id !== place.id) conflict("Loại phòng không thuộc khách sạn");
    const quote = await hotelQuote(tx, room.id, input.checkIn, input.checkOut, input.quantity, input.adults, input.children, true);
    checkQuote(input.expectedQuote, quote.quoteToken);
    if (!quote.available || !quote.unitPrice || !quote.totalAmount) conflict(unavailableMessage(quote.reason));
    for (const day of quote.dates) {
      const changed = await tx.$executeRaw`UPDATE room_inventory SET reserved_rooms = reserved_rooms + ${input.quantity}, updated_at = UTC_TIMESTAMP(3) WHERE room_type_id = ${room.id} AND inventory_date = ${day} AND total_rooms - reserved_rooms >= ${input.quantity}`;
      if (changed !== 1) conflict("Không đủ phòng");
    }
    return { data: { place_id: place.id, room_type_id: room.id, service_type: "HOTEL", service_name: place.name, option_name: room.name, start_date: dbDate(input.checkIn), end_date: dbDate(input.checkOut), quantity: input.quantity, unit_price: quote.unitPrice, subtotal: quote.totalAmount,
      pricing_snapshot: input.adults === undefined
        ? quote.rates.map(r => ({ date: dateString(r.rate_date), price: r.price.toFixed(2), currency: r.currency }))
        : { nights: quote.rates.map(r => ({ date: dateString(r.rate_date), price: r.price.toFixed(2), currency: r.currency })), adults: input.adults, children: input.children!, rooms: input.quantity, maxAdults: room.max_adults, maxChildren: room.max_children, memberDiscountPercent: MEMBER_DISCOUNT_PERCENT } } };
  }
  if (input.serviceType === "ATTRACTION") {
    const ticket = await lockTicket(tx, input.ticketTypeId);
    if (ticket.attraction_id !== place.id) conflict("Loại vé không thuộc điểm tham quan");
    const quote = await ticketQuote(tx, ticket.id, input.date, input.quantity, true);
    checkQuote(input.expectedQuote, quote.quoteToken);
    if (!quote.available) conflict(unavailableMessage(quote.reason));
    const changed = await tx.$executeRaw`UPDATE ticket_inventory SET reserved_quantity = reserved_quantity + ${input.quantity}, updated_at = UTC_TIMESTAMP(3) WHERE ticket_type_id = ${ticket.id} AND inventory_date = ${dbDate(input.date)} AND total_quantity - reserved_quantity >= ${input.quantity}`;
    if (changed !== 1) conflict("Không đủ vé");
    return { data: { place_id: place.id, ticket_type_id: ticket.id, service_type: "ATTRACTION", service_name: place.name, option_name: ticket.name, start_date: dbDate(input.date), end_date: dbDate(input.date), quantity: input.quantity, unit_price: quote.unitPrice, subtotal: quote.totalAmount, pricing_snapshot: { price: ticket.price.toFixed(2), currency: ticket.currency, memberDiscountPercent: MEMBER_DISCOUNT_PERCENT } } };
  }
  await lockRestaurant(tx, place.id);
  await tx.$queryRaw`SELECT id FROM restaurant_tables WHERE id = ${input.tableId} FOR UPDATE`;
  const quote = await restaurantQuote(tx, place.id, input.tableId, input.date, input.startTime, input.endTime, input.guestCount);
  checkQuote(input.expectedQuote, quote.quoteToken);
  if (!quote.available) conflict(unavailableMessage(quote.reason));
  return { data: { place_id: place.id, service_type: "RESTAURANT", service_name: place.name, option_name: quote.table.table_code, start_date: quote.date, end_date: quote.date, quantity: 1, unit_price: "0", subtotal: "0", pricing_snapshot: { policy: "NO_PREPAYMENT", currency: "VND", guestCount: input.guestCount } },
    reservation: { table_id: quote.table.id, reservation_date: quote.date, start_minute: quote.start, end_minute: quote.end, guest_count: quote.guests } };
}

export function hotelAvailability(hotelId: number, query: z.infer<typeof hotelQuery>, isMember = false) {
  return transaction(async tx => {
    requireFound(await tx.hotel_details.findUnique({ where: { place_id: hotelId } }));
    datesBetween(query.checkIn, query.checkOut);
    futureDate(query.checkIn);
    const rooms = await tx.room_types.findMany({ where: { hotel_id: hotelId }, orderBy: { id: "asc" } });
    const result = [];
    for (const room of rooms) {
      const q = await hotelQuote(tx, room.id, query.checkIn, query.checkOut, query.quantity, query.adults, query.children, isMember);
      result.push({ roomTypeId: room.id, name: room.name, maxAdults: room.max_adults, maxChildren: room.max_children, availableRooms: q.availableRooms, quoteToken: q.quoteToken, available: q.available, reason: q.reason, unitPrice: q.unitPrice, totalAmount: q.totalAmount, originalTotalAmount: q.originalTotalAmount, discountPercent: q.discountPercent, currency: q.currency, nights: q.rates.map(r => ({ date: dateString(r.rate_date), price: r.price })), inventory: q.inventory.map(i => ({ date: dateString(i.inventory_date), total: i.total_rooms, reserved: i.reserved_rooms, available: i.total_rooms - i.reserved_rooms })) });
    }
    return result;
  });
}
export async function hotelRooms(hotelId: number) {
  requireFound(await prisma.hotel_details.findUnique({ where: { place_id: hotelId } }));
  return prisma.room_types.findMany({ where: { hotel_id: hotelId }, include: { room_images: true }, orderBy: { id: "asc" } });
}
export async function roomRates(roomId: number, query: z.infer<typeof hotelQuery>) {
  requireFound(await prisma.room_types.findUnique({ where: { id: roomId } }));
  const dates = datesBetween(query.checkIn, query.checkOut);
  return prisma.room_rates.findMany({ where: { room_type_id: roomId, rate_date: { in: dates } }, orderBy: { rate_date: "asc" } });
}
export function restaurantAvailability(restaurantId: number, q: z.infer<typeof restaurantQuery>) {
  return transaction(async tx => {
    requireFound(await tx.restaurant_details.findUnique({ where: { place_id: restaurantId } }));
    futureDate(q.date, q.startTime);
    if (q.startTime >= q.endTime) conflict("Giờ kết thúc phải sau giờ bắt đầu");
    const tables = await tx.restaurant_tables.findMany({ where: { restaurant_id: restaurantId }, orderBy: { id: "asc" } });
    const result = [];
    for (const table of tables) {
      const quote = await restaurantQuote(tx, restaurantId, table.id, q.date, q.startTime, q.endTime, q.guestCount);
      result.push({ table: quote.table, available: quote.available, reason: quote.reason, schedule: quote.schedule, paymentPolicy: "NO_PREPAYMENT", quoteToken: quote.quoteToken, totalAmount: "0.00", currency: "VND" });
    }
    return result;
  });
}
export async function attractionTickets(placeId: number) {
  requireFound(await prisma.attraction_details.findUnique({ where: { place_id: placeId } }));
  return prisma.ticket_types.findMany({ where: { attraction_id: placeId, status: "ACTIVE" }, orderBy: { id: "asc" } });
}
export function attractionAvailability(placeId: number, q: z.infer<typeof ticketQuery>, isMember = false) {
  return transaction(async tx => {
    requireFound(await tx.attraction_details.findUnique({ where: { place_id: placeId } }));
    futureDate(q.date);
    const tickets = await tx.ticket_types.findMany({ where: { attraction_id: placeId, id: q.ticketTypeId, status: "ACTIVE" }, orderBy: { id: "asc" } });
    const result = [];
    for (const ticket of tickets) {
      const quote = await ticketQuote(tx, ticket.id, q.date, q.quantity, isMember);
      result.push({ ticketType: ticket, available: quote.available, reason: quote.reason, quoteToken: quote.quoteToken, availableQuantity: quote.inventory ? quote.inventory.total_quantity - quote.inventory.reserved_quantity : 0, unitPrice: quote.unitPrice, totalAmount: quote.totalAmount, originalTotalAmount: quote.originalTotalAmount, discountPercent: quote.discountPercent, currency: quote.currency });
    }
    return result;
  });
}
