import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, conflict, requireFound } from "@/lib/api/errors";
import type { Actor } from "@/lib/auth/session";
import { z } from "zod";
import { datesBetween, dbDate, dateString, dayNumber, tripSchema, tripPatchSchema, itemSchema, itemPatchSchema, daySchema, memberSchema, reorderSchema } from "@/lib/validations/business";
import { transaction, type Tx } from "./transaction";

async function access(tx: Tx, actor: Actor, id: number, mode: "read" | "edit" | "owner", lock = false) {
  if (lock) await tx.$queryRaw`SELECT id FROM trips WHERE id = ${id} FOR UPDATE`;
  const trip = requireFound(await tx.trips.findUnique({ where: { id }, include: { members: { where: { user_id: actor.id } } } }));
  const role = trip.members[0]?.role;
  if (!role || (mode === "edit" && role === "VIEWER") || (mode === "owner" && trip.owner_id !== actor.id)) throw new ApiError(403, "FORBIDDEN", "Không có quyền với chuyến đi này");
  return trip;
}
async function validDestination(tx: Tx, id: number | null | undefined) {
  if (id) requireFound(await tx.destinations.findUnique({ where: { id } }), "Không tìm thấy khu vực");
}
export function createTrip(actor: Actor, input: z.infer<typeof tripSchema>) {
  const dates = datesBetween(input.startDate, input.endDate, true, 90);
  return transaction(async tx => {
    await validDestination(tx, input.destinationId);
    return tx.trips.create({ data: { owner_id: actor.id, title: input.title, description: input.description, destination_id: input.destinationId, start_date: dbDate(input.startDate), end_date: dbDate(input.endDate), estimated_budget: input.estimatedBudget, currency: input.currency, status: input.status,
      members: { create: { user_id: actor.id, role: "OWNER" } }, days: { create: dates.map((date, i) => ({ trip_date: date, day_number: i + 1 })) } }, include: { days: { orderBy: { day_number: "asc" } }, members: true } });
  });
}
export function listTrips(actor: Actor, skip: number, take: number) {
  return prisma.$transaction(async tx => {
    const where = { members: { some: { user_id: actor.id } } };
    return { data: await tx.trips.findMany({ where, orderBy: { id: "desc" }, skip, take }), total: await tx.trips.count({ where }) };
  }, { isolationLevel: "RepeatableRead" });
}
export function getTrip(actor: Actor, id: number) {
  return transaction(async tx => {
    await access(tx, actor, id, "read");
    return tx.trips.findUniqueOrThrow({ where: { id }, include: {
      days: { orderBy: { day_number: "asc" }, include: { items: { orderBy: [{ sort_order: "asc" }, { id: "asc" }] } } },
      members: { select: { user_id: true, role: true, joined_at: true, user: { select: { full_name: true } } } },
      bookings: { include: { booking: { select: { booking_code: true, total_amount: true, currency: true, status: true } } } },
    } });
  });
}
export function updateTrip(actor: Actor, id: number, input: z.infer<typeof tripPatchSchema>) {
  return transaction(async tx => {
    const trip = await access(tx, actor, id, "edit", true);
    const start = input.startDate ?? dateString(trip.start_date), end = input.endDate ?? dateString(trip.end_date);
    datesBetween(start, end, true, 90);
    await validDestination(tx, input.destinationId);
    const days = await tx.trip_days.findMany({ where: { trip_id: id } });
    if (days.some(d => d.trip_date < dbDate(start) || d.trip_date > dbDate(end))) conflict("Hãy xóa các ngày nằm ngoài khoảng mới trước khi đổi ngày chuyến đi");
    const links = await tx.trip_bookings.findMany({ where: { trip_id: id }, include: { booking: { include: { items: true } } } });
    if (links.some(l => !bookingFits(l.booking.items, dbDate(start), dbDate(end)))) conflict("Khoảng ngày mới không chứa booking đã liên kết");
    // Avoid transient collisions when shifting all day numbers under the unique key.
    if (input.startDate) {
      await tx.trip_days.updateMany({ where: { trip_id: id }, data: { day_number: { increment: 100000 } } });
      for (const day of days) await tx.trip_days.update({ where: { id: day.id }, data: { day_number: dayNumber(dbDate(start), day.trip_date) } });
    }
    return tx.trips.update({ where: { id }, data: { title: input.title, description: input.description, destination_id: input.destinationId, start_date: dbDate(start), end_date: dbDate(end), estimated_budget: input.estimatedBudget, currency: input.currency, status: input.status } });
  });
}
export function deleteTrip(actor: Actor, id: number) {
  return transaction(async tx => { await access(tx, actor, id, "owner", true); await tx.trips.delete({ where: { id } }); return { deleted: true }; });
}
export function addDay(actor: Actor, id: number, input: z.infer<typeof daySchema>) {
  return transaction(async tx => {
    const trip = await access(tx, actor, id, "edit", true);
    const date = dbDate(input.date);
    if (date < trip.start_date || date > trip.end_date) conflict("Ngày nằm ngoài chuyến đi");
    return tx.trip_days.create({ data: { trip_id: id, trip_date: date, day_number: dayNumber(trip.start_date, date), note: input.note } });
  });
}
export function changeDay(actor: Actor, id: number, dayId: number, note?: string | null, remove = false) {
  return transaction(async tx => {
    await access(tx, actor, id, "edit", true);
    requireFound(await tx.trip_days.findFirst({ where: { id: dayId, trip_id: id } }));
    if (remove) { await tx.trip_days.delete({ where: { id: dayId } }); return { deleted: true }; }
    return tx.trip_days.update({ where: { id: dayId }, data: { note } });
  });
}
function checkTimes(start: number | null | undefined, end: number | null | undefined) {
  if ((start == null) !== (end == null) || (start != null && end != null && start >= end)) conflict("Phải có cả giờ bắt đầu/kết thúc và giờ kết thúc lớn hơn giờ bắt đầu");
}
export function addItem(actor: Actor, id: number, dayId: number, input: z.infer<typeof itemSchema>) {
  return transaction(async tx => {
    await access(tx, actor, id, "edit", true);
    requireFound(await tx.trip_days.findFirst({ where: { id: dayId, trip_id: id } }));
    if (input.placeId) requireFound(await tx.places.findUnique({ where: { id: input.placeId } }));
    checkTimes(input.startTime, input.endTime);
    const count = await tx.trip_items.count({ where: { trip_day_id: dayId } });
    if (count >= 500) conflict("Tối đa 500 hoạt động mỗi ngày");
    return tx.trip_items.create({ data: { trip_day_id: dayId, place_id: input.placeId, title: input.title, note: input.note, start_minute: input.startTime, end_minute: input.endTime, estimated_cost: input.estimatedCost, actual_cost: input.actualCost, sort_order: input.sortOrder ?? count } });
  });
}
export function changeItem(actor: Actor, id: number, itemId: number, input?: z.infer<typeof itemPatchSchema>) {
  return transaction(async tx => {
    await access(tx, actor, id, "edit", true);
    const item = requireFound(await tx.trip_items.findFirst({ where: { id: itemId, day: { trip_id: id } } }));
    if (!input) { await tx.trip_items.delete({ where: { id: itemId } }); return { deleted: true }; }
    if (input.placeId) requireFound(await tx.places.findUnique({ where: { id: input.placeId } }));
    const start = input.startTime === undefined ? item.start_minute : input.startTime;
    const end = input.endTime === undefined ? item.end_minute : input.endTime;
    checkTimes(start, end);
    return tx.trip_items.update({ where: { id: itemId }, data: { place_id: input.placeId, title: input.title, note: input.note, start_minute: start, end_minute: end, estimated_cost: input.estimatedCost, actual_cost: input.actualCost, sort_order: input.sortOrder } });
  });
}
export function reorderItems(actor: Actor, id: number, input: z.infer<typeof reorderSchema>) {
  return transaction(async tx => {
    await access(tx, actor, id, "edit", true);
    requireFound(await tx.trip_days.findFirst({ where: { id: input.dayId, trip_id: id } }));
    const items = await tx.trip_items.findMany({ where: { trip_day_id: input.dayId } });
    const ids = new Set(input.itemIds);
    if (ids.size !== input.itemIds.length || items.length !== ids.size || items.some(i => !ids.has(i.id))) conflict("Danh sách sắp xếp phải chứa chính xác toàn bộ hoạt động trong ngày, không trùng ID");
    for (const [index, itemId] of input.itemIds.entries()) await tx.trip_items.update({ where: { id: itemId }, data: { sort_order: index } });
    return tx.trip_items.findMany({ where: { trip_day_id: input.dayId }, orderBy: { sort_order: "asc" } });
  });
}
export function getMembers(actor: Actor, id: number) {
  return transaction(async tx => { await access(tx, actor, id, "read"); return tx.trip_members.findMany({ where: { trip_id: id }, select: { user_id: true, role: true, joined_at: true, user: { select: { full_name: true } } }, orderBy: { joined_at: "asc" } }); });
}
export function addMember(actor: Actor, id: number, input: z.infer<typeof memberSchema>) {
  return transaction(async tx => {
    const trip = await access(tx, actor, id, "owner", true);
    if (input.userId === trip.owner_id) conflict("Không thay đổi vai trò OWNER");
    requireFound(await tx.users.findFirst({ where: { id: input.userId, status: "ACTIVE" }, select: { id: true } }));
    if (await tx.trip_members.count({ where: { trip_id: id } }) >= 100 && !await tx.trip_members.findUnique({ where: { trip_id_user_id: { trip_id: id, user_id: input.userId } } })) conflict("Tối đa 100 thành viên");
    return tx.trip_members.upsert({ where: { trip_id_user_id: { trip_id: id, user_id: input.userId } }, create: { trip_id: id, user_id: input.userId, role: input.role }, update: { role: input.role } });
  });
}
export function removeMember(actor: Actor, id: number, userId: number) {
  return transaction(async tx => {
    const trip = await access(tx, actor, id, "owner", true);
    if (userId === trip.owner_id) conflict("Không xóa OWNER");
    await tx.trip_members.deleteMany({ where: { trip_id: id, user_id: userId } });
    return { deleted: true };
  });
}
export function tripBudget(actor: Actor, id: number) {
  return transaction(async tx => {
    const trip = await access(tx, actor, id, "read");
    const totals = await tx.trip_items.aggregate({ where: { day: { trip_id: id } }, _sum: { estimated_cost: true, actual_cost: true }, _count: { id: true, actual_cost: true } });
    const estimated = totals._sum.estimated_cost ?? new Prisma.Decimal(0);
    const linked = await tx.bookings.aggregate({ where: { trip_links: { some: { trip_id: id } }, status: { not: "CANCELLED" } }, _sum: { total_amount: true } });
    return { currency: trip.currency, budget: trip.estimated_budget, estimatedCost: estimated, actualCost: totals._sum.actual_cost ?? new Prisma.Decimal(0), missingActualCosts: totals._count.id - totals._count.actual_cost, remainingBudget: trip.estimated_budget.minus(estimated), overBudget: estimated.gt(trip.estimated_budget), linkedBookingAmount: linked._sum.total_amount ?? new Prisma.Decimal(0), linkedBookingAmountIncludedInEstimatedCost: false };
  });
}
function bookingFits(items: { start_date: Date; end_date: Date; service_type: string }[], start: Date, end: Date) {
  return items.every(i => i.start_date >= start && (i.service_type === "HOTEL" ? i.end_date.getTime() - 86400000 : i.end_date.getTime()) <= end.getTime());
}
export function linkBooking(actor: Actor, id: number, bookingId: number, remove = false) {
  return transaction(async tx => {
    const trip = await access(tx, actor, id, "edit", true);
    const booking = requireFound(await tx.bookings.findUnique({ where: { id: bookingId }, include: { items: true } }));
    if (booking.user_id !== actor.id) throw new ApiError(403, "FORBIDDEN", "Chỉ liên kết booking của chính bạn");
    if (remove) { await tx.trip_bookings.deleteMany({ where: { trip_id: id, booking_id: bookingId } }); return { deleted: true }; }
    if (booking.status === "CANCELLED" || booking.currency !== trip.currency || !bookingFits(booking.items, trip.start_date, trip.end_date)) conflict("Booking không phù hợp với chuyến đi");
    return tx.trip_bookings.upsert({ where: { trip_id_booking_id: { trip_id: id, booking_id: bookingId } }, create: { trip_id: id, booking_id: bookingId }, update: {} });
  });
}
