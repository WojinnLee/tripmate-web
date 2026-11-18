import { randomUUID } from "node:crypto";
import type { Tx } from "./transaction";

/** Called under the booking lock, in the same transaction that releases inventory. */
export async function enqueueRefund(tx: Tx, paymentId: number) {
  const payment = await tx.payments.findUniqueOrThrow({ where: { id: paymentId } });
  const captured = await tx.payment_attempts.findFirst({ where: { payment_id: paymentId, status: "SUCCEEDED", transaction_reference: payment.transaction_reference } });
  // Existing manually recorded payments remain on their manual refund workflow.
  if (!captured || payment.status !== "PAID" || !payment.transaction_reference) return;
  const previous = await tx.payment_refunds.findUnique({ where: { payment_id: paymentId } });
  if (previous) return previous;
  const id = randomUUID();
  const refund = await tx.payment_refunds.create({ data: { id, payment_id: paymentId, request_key: `cancel-${paymentId}`, reference: `TR-${id}`, original_reference: payment.transaction_reference, amount: payment.amount, currency: payment.currency } });
  await tx.payment_flow_history.create({ data: { payment_id: paymentId, operation_id: id, kind: "REFUND", status: "PENDING", source: "BOOKING_CANCEL" } });
  return refund;
}
