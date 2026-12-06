import { endpoint, body } from "./endpoint";
import { positiveInteger, parsePagination, InvalidInputError } from "./pagination";
import { successResponse } from "./response";
import { currentUser, destroySession, getClientIp } from "@/lib/auth/session";
import * as v from "@/lib/validations/business";
import * as auth from "@/services/auth.service";
import * as inventory from "@/services/inventory.service";
import * as booking from "@/services/booking.service";
import * as payment from "@/services/payment.service";
import { cancelAndRefund } from "@/services/payment-flow.service";

export const pathId = (params: Record<string, string>, key = "id") => positiveInteger(params[key], key);
export function pageInput(request: Request, extra: string[] = []) {
  const obj = v.queryObject(request);
  for (const key of Object.keys(obj)) if (!["page", "limit", ...extra].includes(key)) throw new InvalidInputError("Tham số không hỗ trợ: " + key);
  return parsePagination(new URL(request.url).searchParams);
}
export function pageResponse(result: { data: unknown; total: number }, page: { page: number; limit: number }) {
  return successResponse(result.data, { ...page, total: result.total, totalPages: Math.ceil(result.total / page.limit) });
}
export const registerPost = endpoint("public", async r => auth.register(await body(r, v.registerSchema)), 201);
export const loginPost = endpoint("public", async r => auth.login(await body(r, v.loginSchema)));
export const logoutPost = endpoint("public", async () => destroySession());
export const meGet = endpoint("user", async () => auth.getProfile());
export const mePatch = endpoint("user", async (r, _p, actor) => auth.updateProfile(actor, await body(r, v.profileSchema)));
export const changePasswordPost = endpoint("user", async (r, _p, actor) => auth.changePassword(actor, await body(r, v.changePasswordSchema), getClientIp(r)));
export const forgotPasswordPost = endpoint("public", async (r) => auth.requestPasswordReset(await body(r, v.forgotPasswordSchema), r, getClientIp(r)));
export const verifyResetTokenPost = endpoint("public", async (r) => auth.verifyPasswordResetToken((await body(r, v.verifyResetTokenSchema)).token, getClientIp(r)));
export const resetPasswordPost = endpoint("public", async (r) => auth.resetPassword(await body(r, v.resetPasswordSchema), getClientIp(r)));
export const hotelAvailabilityGet = endpoint("public", async (r, p) => inventory.hotelAvailability(pathId(p), v.hotelQuery.parse(v.queryObject(r)), Boolean(await currentUser())));
export const hotelRoomsGet = endpoint("public", async (_r, p) => inventory.hotelRooms(pathId(p)));
export const roomRatesGet = endpoint("public", async (r, p) => inventory.roomRates(pathId(p), v.hotelQuery.parse(v.queryObject(r))));
export const restaurantAvailabilityGet = endpoint("public", async (r, p) => inventory.restaurantAvailability(pathId(p), v.restaurantQuery.parse(v.queryObject(r))));
export const ticketsGet = endpoint("public", async (_r, p) => inventory.attractionTickets(pathId(p)));
export const attractionAvailabilityGet = endpoint("public", async (r, p) => inventory.attractionAvailability(pathId(p), v.ticketQuery.parse(v.queryObject(r)), Boolean(await currentUser())));
export const bookingsPost = endpoint("user", async (r, _p, a) => booking.createBooking(a, await body(r, v.bookingSchema), r.headers.get("idempotency-key")), 201);
export const bookingsGet = endpoint("user", async (r, _p, a) => { const page = pageInput(r); return pageResponse(await booking.listBookings(a, page.skip, page.limit), { page: page.page, limit: page.limit }); });
export const bookingGet = endpoint("user", async (_r, p, a) => booking.getBooking(a, pathId(p)));
export const bookingCancelPatch = endpoint("user", async (_r, p, a) => cancelAndRefund(a, pathId(p)));
export const paymentsGet = endpoint("user", async (_r, p, a) => payment.getPayments(a, pathId(p)));
export const paymentsPost = endpoint("user", async (r, p, a) => payment.createPayment(a, pathId(p), await body(r, v.paymentSchema)), 201);
