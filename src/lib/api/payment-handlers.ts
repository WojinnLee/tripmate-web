import { z } from "zod";
import { endpoint, body } from "./endpoint";
import { pathId } from "./business-handlers";
import { checkoutView, startCheckout, attemptAction, retryRefund } from "@/services/payment-flow.service";

export const checkoutGet = endpoint("user", async (_r, p, a) => checkoutView(a, pathId(p)));
export const checkoutPost = endpoint("user", async (r, p, a) => {
  await body(r, z.strictObject({ method: z.literal("ONLINE") }));
  return startCheckout(a, pathId(p), r.headers.get("idempotency-key"));
}, 201);
export const attemptGet = endpoint("user", async (_r, p, a) => attemptAction(a, z.uuid().parse(p.id), "query"));
async function emptyRequest(request: Request) {
  if (request.headers.has("content-type") || Number(request.headers.get("content-length") ?? 0) > 0)
    await body(request, z.strictObject({}));
}
export const attemptConfirm = endpoint("user", async (r, p, a) => { await emptyRequest(r); return attemptAction(a, z.uuid().parse(p.id), "confirm"); });
export const attemptCancel = endpoint("user", async (r, p, a) => { await emptyRequest(r); return attemptAction(a, z.uuid().parse(p.id), "cancel"); });
export const attemptReconcile = endpoint("user", async (r, p, a) => { await emptyRequest(r); return attemptAction(a, z.uuid().parse(p.id), "query"); });
export const refundRetry = endpoint("user", async (r, p, a) => { await emptyRequest(r); return retryRefund(a, pathId(p), r.headers.get("idempotency-key")); });
