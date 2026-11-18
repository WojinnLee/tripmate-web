import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { ApiError } from "@/lib/api/errors";
import { transaction } from "@/services/transaction";

export const eventSchema = z.strictObject({
  id: z.string().min(1).max(100), operationId: z.uuid(), paymentId: z.number().int().positive(), bookingId: z.number().int().positive(),
  kind: z.enum(["PAYMENT", "REFUND"]), reference: z.string().min(1).max(100), transactionReference: z.string().max(100).nullable(),
  amount: z.string().regex(/^\d{1,12}\.\d{2}$/), currency: z.literal("VND"),
  status: z.enum(["AWAITING_CONFIRMATION", "PROCESSING", "SUCCEEDED", "FAILED", "CANCELLED", "EXPIRED"]), occurredAt: z.iso.datetime(),
});
export type ProviderEvent = z.infer<typeof eventSchema>;
export type SignedEvent = { event: ProviderEvent; signature: string };
type SessionInput = { operationId: string; paymentId: number; reference: string; amount: string; currency: string; expiresAt?: Date; originalReference?: string };
export interface PaymentProvider {
  verifyNotification(event: ProviderEvent, signature: string): ProviderEvent;
  createSession(input: SessionInput): Promise<void>;
  confirm(id: string): Promise<SignedEvent>;
  query(id: string): Promise<SignedEvent>;
  cancel(id: string): Promise<SignedEvent>;
  refund(input: SessionInput, retry?: boolean): Promise<SignedEvent>;
}
export function providerEnabled() {
  return process.env.PAYMENT_MODE === "development" && process.env.PAYMENT_PROVIDER === "internal"
    && (process.env.NODE_ENV !== "production" || process.env.ALLOW_INTERNAL_PAYMENT_PROVIDER === "true")
    && (process.env.PAYMENT_EVENT_SECRET?.length ?? 0) >= 32;
}
function assertConfigured() {
  if (!providerEnabled()) throw new ApiError(503, "PAYMENT_UNAVAILABLE", "Thanh toán trực tuyến hiện chưa khả dụng. Vui lòng thử lại sau.");
}
function secret() { assertConfigured(); return process.env.PAYMENT_EVENT_SECRET!; }
function canonical(event: ProviderEvent) { return JSON.stringify(eventSchema.parse(event)); }
export function signEvent(event: ProviderEvent) { return createHmac("sha256", secret()).update(canonical(event)).digest("hex"); }
export function verifyEvent(event: ProviderEvent, signature: string) {
  const expected = signEvent(event);
  if (!/^[a-f0-9]{64}$/.test(signature) || !timingSafeEqual(Buffer.from(expected, "hex"), Buffer.from(signature, "hex")))
    throw new ApiError(400, "INVALID_SIGNATURE", "Không thể xác minh kết quả giao dịch.");
}
const ttl = () => {
  const value = Number(process.env.PAYMENT_SESSION_SECONDS || 900);
  return Number.isInteger(value) && value >= 60 && value <= 3600 ? value : 900;
};
export const sessionDeadline = () => new Date(Date.now() + ttl() * 1000);
function scenario(kind: string) {
  // Scenario configuration is never read from a customer request.
  const testing = process.env.TEST_DATABASE_NAME === process.env.DATABASE_NAME && /^tripmate_test_\d+$/.test(process.env.DATABASE_NAME ?? "");
  const configured = kind === "REFUND" ? process.env.INTERNAL_REFUND_SCENARIO : process.env.INTERNAL_PAYMENT_SCENARIO;
  return testing && ["SUCCESS", "FAILURE", "DELAY"].includes(configured ?? "") ? configured! : "SUCCESS";
}
async function create(input: SessionInput, kind: "PAYMENT" | "REFUND") {
  assertConfigured();
  const data = { operation_id: input.operationId, payment_id: input.paymentId, reference: input.reference,
    amount: input.amount, currency: input.currency, expires_at: input.expiresAt, original_reference: input.originalReference,
    kind, status: kind === "PAYMENT" ? "AWAITING_CONFIRMATION" : "PENDING", scenario: scenario(kind), polls_remaining: 2 };
  // All adapter mutations lock the payment before the operation. Do not use an
  // emulated upsert here: concurrent create/reuse must neither race an INSERT
  // nor change an event's timestamp without changing its version.
  await transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${input.paymentId} FOR UPDATE`;
    const existing = await tx.payment_provider_sessions.findUnique({ where: { operation_id: input.operationId } });
    if (existing) {
      if (existing.payment_id !== input.paymentId || existing.reference !== input.reference || existing.kind !== kind || !existing.amount.eq(input.amount) || existing.currency !== input.currency || (kind === "REFUND" && existing.original_reference !== input.originalReference))
        throw new ApiError(409, "INVALID_SESSION", "Thông tin giao dịch không nhất quán. Vui lòng tra cứu lại.");
      return;
    }
    if (kind === "REFUND") {
      const original = await tx.payment_provider_sessions.findFirst({ where: { payment_id: input.paymentId, kind: "PAYMENT", status: "SUCCEEDED", transaction_reference: input.originalReference } });
      if (!original || !original.amount.eq(input.amount) || original.currency !== input.currency)
        throw new ApiError(409, "INVALID_REFUND", "Khoản hoàn tiền chưa khớp giao dịch gốc.");
    }
    await tx.payment_provider_sessions.create({ data });
  });
}
async function operate(id: string, action: "confirm" | "query" | "cancel" | "refund", retry = false): Promise<SignedEvent> {
  assertConfigured();
  const event = await transaction(async tx => {
    const identity = await tx.payment_provider_sessions.findUniqueOrThrow({ where: { operation_id: id }, select: { payment_id: true } });
    await tx.$queryRaw`SELECT id FROM payments WHERE id = ${identity.payment_id} FOR UPDATE`;
    await tx.$queryRaw`SELECT operation_id FROM payment_provider_sessions WHERE operation_id = ${id} FOR UPDATE`;
    const row = await tx.payment_provider_sessions.findUniqueOrThrow({ where: { operation_id: id }, include: { payment: { select: { booking_id: true } } } });
    let status = row.status;
    let remaining = row.polls_remaining;
    if (status === "AWAITING_CONFIRMATION" && row.expires_at && row.expires_at <= new Date()) status = "EXPIRED";
    if (!["SUCCEEDED", "CANCELLED", "EXPIRED"].includes(status)) {
      if (action === "cancel") status = "CANCELLED";
      else if ((action === "confirm" && status === "AWAITING_CONFIRMATION") || (action === "refund" && (status === "PENDING" || (retry && status === "FAILED"))))
        status = row.scenario === "FAILURE" ? "FAILED" : row.scenario === "DELAY" ? "PROCESSING" : "SUCCEEDED";
      else if (action === "query" && status === "PROCESSING") {
        if (remaining > 0) remaining--;
        else status = row.scenario === "FAILURE" ? "FAILED" : "SUCCEEDED";
      }
    }
    if (status === "SUCCEEDED" && row.status !== "SUCCEEDED" && row.kind === "PAYMENT") {
      const captured = await tx.payment_provider_sessions.findFirst({ where: { payment_id: row.payment_id, kind: "PAYMENT", status: "SUCCEEDED", operation_id: { not: id } } });
      if (captured) status = "FAILED";
    }
    const reference = status === "SUCCEEDED" ? row.transaction_reference ?? `${row.kind === "REFUND" ? "RF" : "TP"}-${id}` : row.transaction_reference;
    const changed = status !== row.status || remaining !== row.polls_remaining || (action === "refund" && retry);
    const updated = changed ? await tx.payment_provider_sessions.update({ where: { operation_id: id }, data: { status, polls_remaining: remaining, transaction_reference: reference, version: { increment: 1 } } }) : row;
    return eventSchema.parse({ id: `${id}:${updated.version}`, operationId: id, paymentId: row.payment_id, bookingId: row.payment.booking_id, kind: row.kind,
      reference: row.reference, transactionReference: reference, amount: row.amount.toFixed(2), currency: row.currency, status, occurredAt: updated.updated_at.toISOString() });
  });
  return { event, signature: signEvent(event) };
}
export const internalProvider: PaymentProvider = {
  verifyNotification: (event, signature) => { verifyEvent(event, signature); return eventSchema.parse(event); },
  createSession: input => create(input, "PAYMENT"),
  confirm: id => operate(id, "confirm"), query: id => operate(id, "query"), cancel: id => operate(id, "cancel"),
  refund: async (input, retry = false) => { await create(input, "REFUND"); return operate(input.operationId, "refund", retry); },
};
export function paymentProvider(): PaymentProvider { assertConfigured(); return internalProvider; }
