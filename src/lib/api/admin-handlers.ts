import { endpoint, body } from "./endpoint";
import { pathId, pageInput, pageResponse } from "./business-handlers";
import { positiveInteger } from "./pagination";
import * as v from "@/lib/validations/admin";
import { bookingStatusSchema, paymentStatusSchema } from "@/lib/validations/business";
import * as admin from "@/services/admin.service";
import { listBookings, changeBookingStatus } from "@/services/booking.service";
import { changePaymentStatus } from "@/services/payment.service";

export const dashboardGet = endpoint("admin", async (_r, _p, a) => admin.dashboard(a));
export const usersGet = endpoint("admin", async (r, _p, a) => { const p = pageInput(r); return pageResponse(await admin.listUsers(a, p.skip, p.limit), { page: p.page, limit: p.limit }); });
export const userPatch = endpoint("admin", async (r, p, a) => admin.changeUserStatus(a, pathId(p), await body(r, v.userStatusSchema)));
export const bookingsGet = endpoint("admin", async (r, _p, a) => { const p = pageInput(r); return pageResponse(await listBookings(a, p.skip, p.limit, true), { page: p.page, limit: p.limit }); });
export const bookingStatusPatch = endpoint("admin", async (r, p, a) => { const input = await body(r, bookingStatusSchema); return changeBookingStatus(a, pathId(p), input.status, input.note); });
export const paymentStatusPatch = endpoint("admin", async (r, p, a) => changePaymentStatus(a, pathId(p), await body(r, paymentStatusSchema)));
export function resourceGet(resource: admin.Resource) {
  return endpoint("admin", async (r, _p, a) => {
    const page = pageInput(r, ["parentId"]);
    const raw = new URL(r.url).searchParams.get("parentId");
    const parent = raw === null ? undefined : positiveInteger(raw, "parentId");
    return pageResponse(await admin.listResource(a, resource, parent, page.skip, page.limit), { page: page.page, limit: page.limit });
  });
}
export function resourceDelete(resource: admin.Resource) { return endpoint("admin", async (_r, p, a) => admin.deleteResource(a, resource, pathId(p))); }
export const ratePut = endpoint("admin", async (r, _p, a) => admin.saveRate(a, await body(r, v.rateSchema)));
export const roomInventoryPut = endpoint("admin", async (r, _p, a) => admin.saveRoomInventory(a, await body(r, v.roomInventorySchema)));
export const tablePost = endpoint("admin", async (r, _p, a) => admin.saveTable(a, await body(r, v.tableSchema)), 201);
export const tablePatch = endpoint("admin", async (r, p, a) => admin.saveTable(a, await body(r, v.tableSchema), pathId(p)));
export const schedulePut = endpoint("admin", async (r, _p, a) => admin.saveSchedule(a, await body(r, v.scheduleSchema)));
export const ticketPost = endpoint("admin", async (r, _p, a) => admin.saveTicketType(a, await body(r, v.ticketTypeSchema)), 201);
export const ticketPatch = endpoint("admin", async (r, p, a) => admin.saveTicketType(a, await body(r, v.ticketTypeSchema), pathId(p)));
export const ticketInventoryPut = endpoint("admin", async (r, _p, a) => admin.saveTicketInventory(a, await body(r, v.ticketInventorySchema)));
