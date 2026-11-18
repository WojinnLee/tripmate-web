import { prisma } from "@/lib/prisma";
import { ApiError, conflict } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/session";
import { z } from "zod";
import { paymentSchema, paymentStatusSchema } from "@/lib/validations/business";
import { getBooking, lockedBooking } from "./booking.service";
import { transaction } from "./transaction";

export async function getPayments(actor: Actor, bookingId: number) {
  await getBooking(actor, bookingId);
  return prisma.payments.findMany({ where: { booking_id: bookingId }, include: { history: { orderBy: { id: "asc" } } } });
}
export function createPayment(actor: Actor, bookingId: number, input: z.infer<typeof paymentSchema>) {
  return transaction(async tx => {
    const booking = await lockedBooking(tx, actor, bookingId);
    if (!["PENDING", "CONFIRMED"].includes(booking.status)) conflict("Đơn không nhận thanh toán");
    if (booking.total_amount.eq(0)) conflict("Đơn không yêu cầu thanh toán trước; nhà hàng thu chi phí ăn uống riêng");
    const existing = booking.payments[0];
    if (existing) {
      if (existing.payment_method !== input.method) conflict("Đơn đã có phương thức thanh toán khác");
      if (existing.status === "FAILED") {
        await tx.payment_status_history.create({ data: { payment_id: existing.id, old_status: "FAILED", new_status: "PENDING", changed_by: actor.id, note: "Yêu cầu thử lại thanh toán" } });
        return tx.payments.update({ where: { id: existing.id }, data: { status: "PENDING" } });
      }
      return existing;
    }
    return tx.payments.create({ data: { booking_id: bookingId, amount: booking.total_amount, currency: booking.currency, payment_method: input.method, history: { create: { new_status: "PENDING", changed_by: actor.id, note: "Chưa xác nhận thu tiền" } } } });
  });
}
export function changePaymentStatus(actor: Actor, bookingId: number, input: z.infer<typeof paymentStatusSchema>) {
  if (actor.role !== "ADMIN") throw new ApiError(403, "FORBIDDEN", "Chỉ Admin được ghi nhận thu/hoàn tiền");
  return transaction(async tx => {
    const booking = await lockedBooking(tx, actor, bookingId);
    const payment = booking.payments[0];
    if (!payment) conflict("Chưa có yêu cầu thanh toán");
    if (await tx.payment_attempts.count({ where: { payment_id: payment.id } })) conflict("Giao dịch trực tuyến cần được tra cứu theo kết quả đã xác minh.");
    if (!payment.amount.eq(booking.total_amount) || payment.currency !== booking.currency) conflict("Số tiền không khớp đơn");
    if (payment.status === input.status) {
      if (input.status === "PAID" && input.reference !== payment.transaction_reference) conflict("Tham chiếu giao dịch không khớp");
      return payment;
    }
    const allowed = (input.status === "PAID" && payment.status === "PENDING" && booking.status === "CONFIRMED")
      || (input.status === "FAILED" && payment.status === "PENDING")
      || (input.status === "REFUNDED" && payment.status === "PAID" && booking.status === "CANCELLED");
    if (!allowed) conflict("Trạng thái đơn/thanh toán không cho phép thao tác này");
    if (input.status === "PAID" && !input.reference) throw new ApiError(400, "INVALID_INPUT", "Cần reference xác nhận thu tiền");
    await tx.payment_status_history.create({ data: { payment_id: payment.id, old_status: payment.status, new_status: input.status, changed_by: actor.id, note: input.note } });
    return tx.payments.update({ where: { id: payment.id }, data: { status: input.status, ...(input.status === "PAID" ? { paid_at: new Date(), transaction_reference: input.reference } : {}) } });
  });
}
