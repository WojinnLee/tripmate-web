import { z } from "zod";
import { createTripSchema } from "@/lib/validations/planner";
import { currentUser, rateLimit } from "@/lib/auth/session";
import { body, endpoint } from "./endpoint";
import { pathId, pageInput, pageResponse } from "./business-handlers";
import * as v from "@/lib/validations/business";
import * as trip from "@/services/trip.service";

export const tripsPost = endpoint("user", async (r, _p, a) => { const input = await body(r, createTripSchema); return "itinerary" in input ? trip.createPlannedTrip(a, input) : trip.createTrip(a, input); }, 201);
export const tripsGet = endpoint("user", async (r, _p, a) => { const page = pageInput(r); return pageResponse(await trip.listTrips(a, page.skip, page.limit), { page: page.page, limit: page.limit }); });
export const tripGet = endpoint("user", async (_r, p, a) => trip.getTrip(a, pathId(p)));
export const tripPatch = endpoint("user", async (r, p, a) => trip.updateTrip(a, pathId(p), await body(r, v.tripPatchSchema)));
export const tripDelete = endpoint("user", async (_r, p, a) => trip.deleteTrip(a, pathId(p)));
export const dayPost = endpoint("user", async (r, p, a) => trip.addDay(a, pathId(p), await body(r, v.daySchema)), 201);
export const dayPatch = endpoint("user", async (r, p, a) => trip.changeDay(a, pathId(p), pathId(p, "dayId"), (await body(r, v.dayPatchSchema)).note));
export const dayDelete = endpoint("user", async (_r, p, a) => trip.changeDay(a, pathId(p), pathId(p, "dayId"), undefined, true));
export const itemPost = endpoint("user", async (r, p, a) => trip.addItem(a, pathId(p), pathId(p, "dayId"), await body(r, v.itemSchema)), 201);
export const itemPatch = endpoint("user", async (r, p, a) => trip.changeItem(a, pathId(p), pathId(p, "itemId"), await body(r, v.itemPatchSchema)));
export const itemDelete = endpoint("user", async (_r, p, a) => trip.changeItem(a, pathId(p), pathId(p, "itemId")));
export const reorderPatch = endpoint("user", async (r, p, a) => trip.reorderItems(a, pathId(p), await body(r, v.reorderSchema)));
export const membersGet = endpoint("user", async (_r, p, a) => trip.getMembers(a, pathId(p)));
export const membersPost = endpoint("user", async (r, p, a) => trip.addMember(a, pathId(p), await body(r, v.memberSchema)), 201);
export const memberDelete = endpoint("user", async (_r, p, a) => trip.removeMember(a, pathId(p), pathId(p, "userId")));
export const budgetGet = endpoint("user", async (_r, p, a) => trip.tripBudget(a, pathId(p)));
const linkSchema = z.strictObject({ bookingId: v.id });
export const bookingLinkPost = endpoint("user", async (r, p, a) => trip.linkBooking(a, pathId(p), (await body(r, linkSchema)).bookingId), 201);
export const bookingLinkDelete = endpoint("user", async (_r, p, a) => trip.linkBooking(a, pathId(p), pathId(p, "bookingId"), true));

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim().slice(0, 64) || "unknown";
  return request.headers.get("x-real-ip")?.trim().slice(0, 64) || "unknown";
}

function aiRateLimitPerMinute(): number {
  const raw = Number(process.env.AI_RATE_LIMIT_PER_MINUTE);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 30;
}

export async function enforceAiRateLimit(
  scope: string,
  request: Request,
): Promise<number | null> {
  const user = await currentUser().catch(() => null);
  const identity = user ? `user:${user.id}` : `ip:${clientIp(request)}`;
  await rateLimit(scope, identity, aiRateLimitPerMinute(), 60);
  return user?.id ?? null;
}
