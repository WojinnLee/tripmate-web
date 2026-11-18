import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, conflict, requireFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/session";
import { eventSchema, paymentProvider, providerEnabled, sessionDeadline, type ProviderEvent } from "@/lib/payments/provider";
import { transaction } from "./transaction";
import { getBooking, lockedBooking, changeBookingStatus } from "./booking.service";
import { enqueueRefund } from "./refund-outbox";

const active = ["AWAITING_CONFIRMATION", "PROCESSING"];
const canReceive = (status: string) => ["PENDING", "CONFIRMED"].includes(status);
function key(value: string | null) {
  if (!value || !/^[A-Za-z0-9_-]{8,100}$/.test(value)) throw new ApiError(400, "INVALID_INPUT", "Yêu cầu chưa hợp lệ. Vui lòng tải lại và thử lại.");
  return value;
}
async function ownBooking(actor: Actor, id: number) {
  const booking = await getBooking(actor, id);
  if (booking.user_id !== actor.id) throw new ApiError(403, "FORBIDDEN", "Bạn không có quyền truy cập đơn này.");
  return booking;
}
type Attempt = Prisma.payment_attemptsGetPayload<Record<string, never>>;
function attemptView(a: Attempt, bookingStatus: string) {
  return { id: a.id, bookingId: 0, paymentId: a.payment_id, reference: a.reference, status: a.status, amount: a.amount, currency: a.currency,
    expiresAt: a.expires_at, createdAt: a.created_at, updatedAt: a.updated_at, transactionReference: a.transaction_reference, paidAt: a.paid_at,
    checkoutUrl: `/payments/${a.id}`, canConfirm: a.status === "AWAITING_CONFIRMATION" && a.expires_at > new Date() && canReceive(bookingStatus),
    canCancel: active.includes(a.status) };
}
export async function applyPaymentEvent(raw: ProviderEvent, signature: string) {
  const event = paymentProvider().verifyNotification(raw, signature);
  return transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${event.bookingId} FOR UPDATE`;
    const booking = requireFound(await tx.bookings.findUnique({ where: { id: event.bookingId } }));
    const payment = requireFound(await tx.payments.findUnique({ where: { id: event.paymentId } }));
    if (payment.booking_id !== booking.id || !payment.amount.eq(event.amount) || payment.currency !== event.currency) throw new ApiError(400, "INVALID_EVENT", "Thông tin giao dịch không khớp đơn.");
    const operation = event.kind === "PAYMENT"
      ? await tx.payment_attempts.findUnique({ where: { id: event.operationId } })
      : await tx.payment_refunds.findUnique({ where: { id: event.operationId } });
    if (!operation || operation.payment_id !== payment.id || operation.reference !== event.reference || !operation.amount.eq(event.amount) || operation.currency !== event.currency)
      throw new ApiError(400, "INVALID_EVENT", "Không thể xác minh thông tin giao dịch.");
    const previous = await tx.payment_events.findUnique({ where: { id: event.id } });
    if (previous) {
      if (JSON.stringify(previous.payload) !== JSON.stringify(event)) {
        // MySQL JSON reorders keys; compare normalized objects instead.
        const normalized = eventSchema.parse(previous.payload);
        if (JSON.stringify(normalized) !== JSON.stringify(event)) throw new ApiError(400, "INVALID_EVENT", "Kết quả giao dịch không nhất quán.");
      }
      return;
    }
    if (new Date(event.occurredAt).getTime() > Date.now() + 300000) throw new ApiError(400, "INVALID_EVENT", "Thời gian giao dịch chưa hợp lệ.");
    if (event.status === "SUCCEEDED" && !event.transactionReference) throw new ApiError(400, "INVALID_EVENT", "Thiếu thông tin xác nhận giao dịch.");
    await tx.payment_events.create({ data: { id: event.id, payment_id: payment.id, operation_id: event.operationId, kind: event.kind, payload: event } });
    // Success is final. Stale failures and delayed callbacks cannot undo it.
    if (operation.status === "SUCCEEDED") return;
    if (event.status !== "SUCCEEDED" && ["FAILED", "CANCELLED", "EXPIRED"].includes(operation.status)) return;
    if (operation.status === "PROCESSING" && event.status === "AWAITING_CONFIRMATION") return;
    const statusChanged = operation.status !== event.status;
    if (event.kind === "PAYMENT") {
      if (event.status === "SUCCEEDED" && payment.status === "PAID" && payment.transaction_reference !== event.transactionReference)
        throw new ApiError(409, "DUPLICATE_CAPTURE", "Khoản thanh toán đã được ghi nhận. Vui lòng tra cứu lại.");
      if (event.status === "SUCCEEDED" && payment.status === "REFUNDED") return;
      await tx.payment_attempts.update({ where: { id: event.operationId }, data: { status: event.status,
        ...(event.status === "SUCCEEDED" ? { transaction_reference: event.transactionReference, paid_at: new Date(event.occurredAt) } : {}) } });
      if (event.status === "SUCCEEDED") {
        await tx.payments.update({ where: { id: payment.id }, data: { status: "PAID", paid_at: new Date(event.occurredAt), transaction_reference: event.transactionReference } });
        await tx.payment_status_history.create({ data: { payment_id: payment.id, old_status: payment.status, new_status: "PAID", changed_by: booking.user_id, note: "Đã xác minh kết quả thanh toán trực tuyến" } });
        if (booking.status === "PENDING") {
          await tx.bookings.update({ where: { id: booking.id }, data: { status: "CONFIRMED" } });
          await tx.booking_status_history.create({ data: { booking_id: booking.id, old_status: "PENDING", new_status: "CONFIRMED", changed_by: booking.user_id, note: "Xác nhận sau khi thanh toán thành công" } });
        } else if (booking.status === "CANCELLED") await enqueueRefund(tx, payment.id);
      } else if (["FAILED", "CANCELLED", "EXPIRED"].includes(event.status) && payment.status === "PENDING") {
        await tx.payments.update({ where: { id: payment.id }, data: { status: "FAILED" } });
        await tx.payment_status_history.create({ data: { payment_id: payment.id, old_status: "PENDING", new_status: "FAILED", changed_by: booking.user_id, note: "Lần thanh toán chưa hoàn tất; đơn đặt được giữ nguyên" } });
      }
    } else {
      if (booking.status !== "CANCELLED" || !["PAID", "REFUNDED"].includes(payment.status)) throw new ApiError(409, "INVALID_REFUND", "Đơn chưa đủ điều kiện hoàn tiền.");
      const refund = await tx.payment_refunds.findUniqueOrThrow({ where: { id: event.operationId } });
      if (refund.original_reference !== payment.transaction_reference || !refund.amount.eq(payment.amount)) throw new ApiError(400, "INVALID_EVENT", "Khoản hoàn tiền không khớp giao dịch gốc.");
      if (!["PROCESSING", "SUCCEEDED", "FAILED"].includes(event.status)) throw new ApiError(400, "INVALID_EVENT", "Kết quả hoàn tiền không hợp lệ.");
      await tx.payment_refunds.update({ where: { id: event.operationId }, data: { status: event.status, transaction_reference: event.transactionReference } });
      if (event.status === "SUCCEEDED" && payment.status !== "REFUNDED") {
        await tx.payments.update({ where: { id: payment.id }, data: { status: "REFUNDED" } });
        await tx.payment_status_history.create({ data: { payment_id: payment.id, old_status: payment.status, new_status: "REFUNDED", changed_by: booking.user_id, note: "Đã xác minh hoàn toàn bộ khoản thanh toán" } });
      }
    }
    if (statusChanged) await tx.payment_flow_history.create({ data: { payment_id: payment.id, operation_id: event.operationId, kind: event.kind, status: event.status, source: "VERIFIED_PROVIDER" } });
  });
}

async function signedOperation(a: Attempt, action: "query" | "confirm" | "cancel") {
  const provider = paymentProvider();
  // Repair a crash between reserving the application attempt and creating its provider session.
  await provider.createSession({ operationId: a.id, paymentId: a.payment_id, reference: a.reference, amount: a.amount.toFixed(2), currency: a.currency, expiresAt: a.expires_at });
  const result = await provider[action](a.id);
  await applyPaymentEvent(result.event, result.signature);
}
async function processRefund(paymentId: number, retry = false) {
  const refund = await prisma.payment_refunds.findUnique({ where: { payment_id: paymentId } });
  if (!refund || refund.status === "SUCCEEDED" || (refund.status === "FAILED" && !retry)) return;
  const provider = paymentProvider();
  const result = refund.status === "PROCESSING" ? await provider.query(refund.id) : await provider.refund({ operationId: refund.id, paymentId, reference: refund.reference, amount: refund.amount.toFixed(2), currency: refund.currency, originalReference: refund.original_reference }, retry);
  await applyPaymentEvent(result.event, result.signature);
}
async function syncBooking(actor: Actor, bookingId: number) {
  const booking = await ownBooking(actor, bookingId);
  const payment = booking.payments[0];
  if (!payment || !providerEnabled()) return;
  const attempts = await prisma.payment_attempts.findMany({ where: { payment_id: payment.id, status: { in: active } }, orderBy: { created_at: "asc" } });
  for (const attempt of attempts) {
    // On a cancelled booking, query first: a provider might already have captured.
    await signedOperation(attempt, "query");
    const current = await prisma.payment_attempts.findUniqueOrThrow({ where: { id: attempt.id } });
    if (booking.status === "CANCELLED" && active.includes(current.status)) await signedOperation(current, "cancel");
  }
  await processRefund(payment.id);
}
export async function checkoutView(actor: Actor, bookingId: number, synchronize = true) {
  await ownBooking(actor, bookingId);
  if (synchronize) await syncBooking(actor, bookingId);
  const booking = await ownBooking(actor, bookingId);
  const payment = booking.payments[0] ?? null;
  const attempts = payment ? await prisma.payment_attempts.findMany({ where: { payment_id: payment.id }, orderBy: [{ created_at: "desc" }, { id: "desc" }] }) : [];
  const refund = payment ? await prisma.payment_refunds.findUnique({ where: { payment_id: payment.id } }) : null;
  const paid = payment && ["PAID", "REFUNDED"].includes(payment.status) ? payment.amount : new Prisma.Decimal(0);
  const noPrepayment = booking.total_amount.eq(0);
  const eligible = canReceive(booking.status) && !noPrepayment && paid.eq(0);
  const available = providerEnabled();
  const canPay = eligible && available && (!payment || payment.payment_method === "INTERNAL");
  const view = attempts.map(a => ({ ...attemptView(a, booking.status), bookingId }));
  const events = payment ? await prisma.payment_flow_history.findMany({ where: { payment_id: payment.id }, orderBy: { id: "asc" } }) : [];
  return { booking, noPrepayment, canPay, methods: canPay ? [{ id: "ONLINE", label: "Thanh toán trực tuyến" }] : [], payment,
    latestAttempt: view[0] ?? null, attempts: view,
    refund: refund ? { id: refund.id, status: refund.status, amount: refund.amount, currency: refund.currency, reference: refund.reference, createdAt: refund.created_at, updatedAt: refund.updated_at, canRetry: refund.status === "FAILED" && available } : null,
    paidAmount: paid, outstandingAmount: noPrepayment || !paid.eq(0) || !canReceive(booking.status) ? new Prisma.Decimal(0) : booking.total_amount,
    refundEligibleAmount: booking.cancellation.canCancel && payment?.status === "PAID" ? payment.amount : new Prisma.Decimal(0),
    unavailableReason: noPrepayment ? "Không yêu cầu thanh toán trước." : paid.gt(0) ? "Đơn đã thanh toán." : !canReceive(booking.status) ? "Đơn hiện không nhận thanh toán." : !available ? "Thanh toán trực tuyến hiện chưa khả dụng. Vui lòng thử lại sau." : payment?.payment_method === "PAY_AT_SERVICE" ? "Đơn đã chọn thanh toán tại cơ sở." : null,
    history: events.map(e => ({ id: e.id, kind: e.kind, status: e.status, createdAt: e.created_at })) };
}
export async function startCheckout(actor: Actor, bookingId: number, requestKey: string | null) {
  const request = key(requestKey);
  if (!providerEnabled()) paymentProvider();
  await syncBooking(actor, bookingId);
  const attempt = await transaction(async tx => {
    const booking = await lockedBooking(tx, actor, bookingId);
    if (booking.user_id !== actor.id) throw new ApiError(403, "FORBIDDEN", "Bạn không có quyền thanh toán đơn này.");
    const originalPayment = booking.payments[0];
    if (originalPayment) {
      const replay = await tx.payment_attempts.findUnique({ where: { payment_id_request_key: { payment_id: originalPayment.id, request_key: request } } });
      if (replay) return replay;
    }
    if (!canReceive(booking.status) || booking.total_amount.lte(0)) conflict("Đơn không yêu cầu hoặc không nhận thanh toán.");
    let payment = booking.payments[0];
    if (payment && ["PAID", "REFUNDED"].includes(payment.status)) conflict("Khoản thanh toán đã được ghi nhận. Vui lòng xem biên nhận.");
    if (payment && payment.payment_method !== "INTERNAL") conflict("Đơn đã có phương thức thanh toán khác.");
    if (!payment) payment = await tx.payments.create({ data: { booking_id: bookingId, amount: booking.total_amount, currency: booking.currency, payment_method: "INTERNAL", history: { create: { new_status: "PENDING", changed_by: actor.id, note: "Khởi tạo thanh toán trực tuyến" } } } });
    const previous = await tx.payment_attempts.findUnique({ where: { payment_id_request_key: { payment_id: payment.id, request_key: request } } });
    if (previous) return previous;
    const ongoing = await tx.payment_attempts.findFirst({ where: { payment_id: payment.id, status: { in: active } }, orderBy: { created_at: "desc" } });
    if (ongoing) return ongoing;
    if (payment.status === "FAILED") {
      await tx.payments.update({ where: { id: payment.id }, data: { status: "PENDING" } });
      await tx.payment_status_history.create({ data: { payment_id: payment.id, old_status: "FAILED", new_status: "PENDING", changed_by: actor.id, note: "Bắt đầu lần thanh toán mới" } });
    }
    const id = randomUUID();
    const created = await tx.payment_attempts.create({ data: { id, payment_id: payment.id, request_key: request, reference: `TA-${id}`, provider: "internal", amount: payment.amount, currency: payment.currency, expires_at: sessionDeadline() } });
    await tx.payment_flow_history.create({ data: { payment_id: payment.id, operation_id: id, kind: "PAYMENT", status: created.status, source: "CUSTOMER" } });
    return created;
  });
  await paymentProvider().createSession({ operationId: attempt.id, paymentId: attempt.payment_id, reference: attempt.reference, amount: attempt.amount.toFixed(2), currency: attempt.currency, expiresAt: attempt.expires_at });
  return { ...attemptView(attempt, (await ownBooking(actor, bookingId)).status), bookingId };
}
export async function attemptAction(actor: Actor, attemptId: string, action: "query" | "confirm" | "cancel") {
  const attempt = requireFound(await prisma.payment_attempts.findUnique({ where: { id: attemptId }, include: { payment: true } }));
  const booking = await ownBooking(actor, attempt.payment.booking_id);
  if (action === "confirm" && !canReceive(booking.status)) conflict("Đơn đã đóng, không thể tiếp tục thanh toán.");
  if (providerEnabled()) await signedOperation(attempt, action);
  await processRefund(attempt.payment_id);
  const checkout = await checkoutView(actor, booking.id, false);
  return { attempt: checkout.attempts.find(a => a.id === attemptId)!, checkout };
}
export async function cancelAndRefund(actor: Actor, bookingId: number) {
  await changeBookingStatus(actor, bookingId, "CANCELLED");
  // A provider outage must never undo a committed cancellation. The durable
  // refund row is retried on the next authorized lookup.
  try { await syncBooking(actor, bookingId); } catch { /* pending reconciliation remains durable */ }
  return getBooking(actor, bookingId);
}
export async function retryRefund(actor: Actor, bookingId: number, requestKey: string | null) {
  const request = key(requestKey);
  const booking = await ownBooking(actor, bookingId);
  const payment = booking.payments[0];
  if (!payment || booking.status !== "CANCELLED") conflict("Đơn chưa có khoản hoàn tiền cần xử lý.");
  const shouldProcess = await transaction(async tx => {
    await lockedBooking(tx, actor, bookingId);
    const refund = requireFound(await tx.payment_refunds.findUnique({ where: { payment_id: payment.id } }));
    if (refund.status !== "FAILED" || refund.request_key === request) return refund.status !== "FAILED";
    await tx.payment_refunds.update({ where: { id: refund.id }, data: { status: "PENDING", request_key: request, retry_count: { increment: 1 } } });
    await tx.payment_flow_history.create({ data: { payment_id: payment.id, operation_id: refund.id, kind: "REFUND", status: "PENDING", source: "CUSTOMER_RETRY" } });
    return true;
  });
  if (shouldProcess) await processRefund(payment.id, true);
  return checkoutView(actor, bookingId, false);
}
