import { randomUUID } from "node:crypto";
import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError, conflict, requireFound } from "@/lib/api/errors";
import { publicUser, type Actor } from "@/lib/auth/session";
import { dbDate } from "@/lib/validations/business";
import { rateSchema, roomInventorySchema, tableSchema, scheduleSchema, ticketTypeSchema, ticketInventorySchema, userStatusSchema, placeCreateSchema, placeUpdateSchema, roomTypeSchema } from "@/lib/validations/admin";
import { z } from "zod";
import { transaction } from "./transaction";
import { lockRoom, lockRestaurant, lockTicket } from "./inventory.service";

// Route middleware checks this too; services remain safe for future callers.
export function admin(actor: Actor) { if (actor.role !== "ADMIN") throw new ApiError(403, "FORBIDDEN", "Chỉ Admin có quyền quản trị"); }
export function dashboard(actor: Actor) {
  admin(actor);
  return prisma.$transaction(async tx => ({ users: await tx.users.count(), bookings: await tx.bookings.count(), bookingStatuses: await tx.bookings.groupBy({ by: ["status"], _count: true, _sum: { total_amount: true } }), payments: await tx.payments.groupBy({ by: ["status", "currency"], _sum: { amount: true }, _count: true }) }), { isolationLevel: "RepeatableRead" });
}
export function listUsers(actor: Actor, skip: number, take: number) {
  admin(actor);
  return prisma.$transaction(async tx => ({ data: await tx.users.findMany({ select: publicUser, orderBy: { id: "desc" }, skip, take }), total: await tx.users.count() }), { isolationLevel: "RepeatableRead" });
}
export function changeUserStatus(actor: Actor, userId: number, input: z.infer<typeof userStatusSchema>) {
  admin(actor);
  if (userId === actor.id) conflict("Không tự vô hiệu hóa tài khoản Admin đang dùng");
  return transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId} FOR UPDATE`;
    const target = requireFound(await tx.users.findUnique({ where: { id: userId } }));
    if (target.role === "ADMIN") conflict("Không thay đổi Admin qua endpoint quản lý người dùng");
    const user = await tx.users.update({ where: { id: userId }, data: { status: input.status }, select: publicUser });
    if (input.status === "DISABLED") await tx.user_sessions.deleteMany({ where: { user_id: userId } });
    return user;
  });
}
export function saveRate(actor: Actor, input: z.infer<typeof rateSchema>) {
  admin(actor);
  return transaction(async tx => {
    await lockRoom(tx, input.roomTypeId);
    return tx.room_rates.upsert({ where: { room_type_id_rate_date: { room_type_id: input.roomTypeId, rate_date: dbDate(input.date) } }, create: { room_type_id: input.roomTypeId, rate_date: dbDate(input.date), price: input.price, currency: input.currency }, update: { price: input.price, currency: input.currency } });
  });
}
export function saveRoomInventory(actor: Actor, input: z.infer<typeof roomInventorySchema>) {
  admin(actor);
  return transaction(async tx => {
    await lockRoom(tx, input.roomTypeId);
    const where = { room_type_id_inventory_date: { room_type_id: input.roomTypeId, inventory_date: dbDate(input.date) } };
    const old = await tx.room_inventory.findUnique({ where });
    if (old && input.totalRooms < old.reserved_rooms) conflict("Tổng số phòng không được thấp hơn số đã giữ");
    return tx.room_inventory.upsert({ where, create: { room_type_id: input.roomTypeId, inventory_date: dbDate(input.date), total_rooms: input.totalRooms }, update: { total_rooms: input.totalRooms } });
  });
}
export function saveTable(actor: Actor, input: z.infer<typeof tableSchema>, id?: number) {
  admin(actor);
  return transaction(async tx => {
    await lockRestaurant(tx, input.restaurantId);
    if (id) {
      const old = requireFound(await tx.restaurant_tables.findUnique({ where: { id } }));
      if (old.restaurant_id !== input.restaurantId) conflict("Không chuyển bàn sang nhà hàng khác");
      const reservations = await tx.restaurant_reservations.count({ where: { table_id: id, status: "ACTIVE" } });
      if (reservations && (input.capacity < old.capacity || input.status === "INACTIVE")) conflict("Hãy xử lý các booking đang giữ bàn trước khi giảm sức chứa/ngưng bàn");
      return tx.restaurant_tables.update({ where: { id }, data: { table_code: input.tableCode, capacity: input.capacity, status: input.status } });
    }
    return tx.restaurant_tables.upsert({ where: { restaurant_id_table_code: { restaurant_id: input.restaurantId, table_code: input.tableCode } }, create: { restaurant_id: input.restaurantId, table_code: input.tableCode, capacity: input.capacity, status: input.status }, update: {} });
  });
}
export function saveSchedule(actor: Actor, input: z.infer<typeof scheduleSchema>) {
  admin(actor);
  return transaction(async tx => {
    await lockRestaurant(tx, input.restaurantId);
    const reservations = await tx.restaurant_reservations.findMany({ where: { table: { restaurant_id: input.restaurantId }, status: "ACTIVE" } });
    if (reservations.some(r => r.reservation_date.getUTCDay() === input.weekday && (r.start_minute < input.openMinute || r.end_minute > input.closeMinute || r.end_minute - r.start_minute > input.maxDuration))) conflict("Lịch mới xung đột với booking đang giữ bàn");
    const data = { open_minute: input.openMinute, close_minute: input.closeMinute, max_duration: input.maxDuration };
    return tx.restaurant_schedules.upsert({ where: { restaurant_id_weekday: { restaurant_id: input.restaurantId, weekday: input.weekday } }, create: { restaurant_id: input.restaurantId, weekday: input.weekday, ...data }, update: data });
  });
}
export function saveTicketType(actor: Actor, input: z.infer<typeof ticketTypeSchema>, id?: number) {
  admin(actor);
  return transaction(async tx => {
    requireFound(await tx.attraction_details.findUnique({ where: { place_id: input.attractionId } }));
    if (id) {
      const old = await lockTicket(tx, id);
      if (old.attraction_id !== input.attractionId) conflict("Không chuyển loại vé sang địa điểm khác");
      return tx.ticket_types.update({ where: { id }, data: { name: input.name, description: input.description, price: input.price, currency: input.currency, status: input.status } });
    }
    return tx.ticket_types.upsert({ where: { attraction_id_name: { attraction_id: input.attractionId, name: input.name } }, create: { attraction_id: input.attractionId, name: input.name, description: input.description, price: input.price, currency: input.currency, status: input.status }, update: {} });
  });
}
export function saveTicketInventory(actor: Actor, input: z.infer<typeof ticketInventorySchema>) {
  admin(actor);
  return transaction(async tx => {
    await lockTicket(tx, input.ticketTypeId);
    const where = { ticket_type_id_inventory_date: { ticket_type_id: input.ticketTypeId, inventory_date: dbDate(input.date) } };
    const old = await tx.ticket_inventory.findUnique({ where });
    if (old && input.totalQuantity < old.reserved_quantity) conflict("Tổng vé không được thấp hơn số đã giữ");
    return tx.ticket_inventory.upsert({ where, create: { ticket_type_id: input.ticketTypeId, inventory_date: dbDate(input.date), total_quantity: input.totalQuantity }, update: { total_quantity: input.totalQuantity } });
  });
}
export type Resource = "room-rates" | "room-inventory" | "restaurant-tables" | "restaurant-schedules" | "ticket-types" | "ticket-inventory";
export function listResource(actor: Actor, resource: Resource, parentId: number | undefined, skip: number, take: number) {
  admin(actor);
  return prisma.$transaction(async tx => {
    switch (resource) {
      case "room-rates": { const where = { room_type_id: parentId }; return { data: await tx.room_rates.findMany({ where, skip, take, orderBy: { id: "desc" } }), total: await tx.room_rates.count({ where }) }; }
      case "room-inventory": { const where = { room_type_id: parentId }; return { data: await tx.room_inventory.findMany({ where, skip, take, orderBy: { id: "desc" } }), total: await tx.room_inventory.count({ where }) }; }
      case "restaurant-tables": { const where = { restaurant_id: parentId }; return { data: await tx.restaurant_tables.findMany({ where, skip, take, orderBy: { id: "desc" } }), total: await tx.restaurant_tables.count({ where }) }; }
      case "restaurant-schedules": { const where = { restaurant_id: parentId }; return { data: await tx.restaurant_schedules.findMany({ where, skip, take, orderBy: { id: "desc" } }), total: await tx.restaurant_schedules.count({ where }) }; }
      case "ticket-types": { const where = { attraction_id: parentId }; return { data: await tx.ticket_types.findMany({ where, skip, take, orderBy: { id: "desc" } }), total: await tx.ticket_types.count({ where }) }; }
      case "ticket-inventory": { const where = { ticket_type_id: parentId }; return { data: await tx.ticket_inventory.findMany({ where, skip, take, orderBy: { id: "desc" } }), total: await tx.ticket_inventory.count({ where }) }; }
    }
  }, { isolationLevel: "RepeatableRead" });
}
export function deleteResource(actor: Actor, resource: Resource, id: number) {
  admin(actor);
  return transaction(async tx => {
    switch (resource) {
      case "room-rates": {
        const row = requireFound(await tx.room_rates.findUnique({ where: { id } })); await lockRoom(tx, row.room_type_id);
        await tx.room_rates.delete({ where: { id } }); break;
      }
      case "room-inventory": {
        const row = requireFound(await tx.room_inventory.findUnique({ where: { id } })); await lockRoom(tx, row.room_type_id);
        const current = requireFound(await tx.room_inventory.findUnique({ where: { id } }));
        if (current.reserved_rooms > 0) conflict("Tồn phòng đã được giữ không thể xóa");
        await tx.room_inventory.delete({ where: { id } }); break;
      }
      case "restaurant-tables": {
        const row = requireFound(await tx.restaurant_tables.findUnique({ where: { id } })); await lockRestaurant(tx, row.restaurant_id);
        if (await tx.restaurant_reservations.count({ where: { table_id: id } })) conflict("Bàn có lịch sử giao dịch; chỉ ngưng hoạt động khi không còn đặt bàn đang giữ");
        await tx.restaurant_tables.delete({ where: { id } }); break;
      }
      case "restaurant-schedules": {
        const row = requireFound(await tx.restaurant_schedules.findUnique({ where: { id } })); await lockRestaurant(tx, row.restaurant_id);
        const reservations = await tx.restaurant_reservations.findMany({ where: { table: { restaurant_id: row.restaurant_id }, status: "ACTIVE" } });
        if (reservations.some(r => r.reservation_date.getUTCDay() === row.weekday)) conflict("Lịch còn booking đang giữ");
        await tx.restaurant_schedules.delete({ where: { id } }); break;
      }
      case "ticket-types": {
        await lockTicket(tx, id);
        if (await tx.booking_items.count({ where: { ticket_type_id: id } }) || await tx.ticket_inventory.count({ where: { ticket_type_id: id } })) conflict("Loại vé có tồn kho/lịch sử; hãy ngưng hoạt động");
        await tx.ticket_types.delete({ where: { id } }); break;
      }
      case "ticket-inventory": {
        const row = requireFound(await tx.ticket_inventory.findUnique({ where: { id } })); await lockTicket(tx, row.ticket_type_id);
        const current = requireFound(await tx.ticket_inventory.findUnique({ where: { id } }));
        if (current.reserved_quantity > 0) conflict("Tồn vé đã được giữ không thể xóa");
        await tx.ticket_inventory.delete({ where: { id } }); break;
      }
    }
    return { deleted: true };
  });
}

function slugify(value: string) {
  const base = value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `${base || "item"}-${randomUUID().slice(0, 8)}`;
}

const adminPlaceInclude = {
  destinations: true,
  hotel_details: true,
  restaurant_details: true,
  attraction_details: { include: { attraction_categories: true } },
} satisfies Prisma.placesInclude;

export function placesMeta(actor: Actor) {
  admin(actor);
  return prisma.$transaction(async tx => ({
    destinations: await tx.destinations.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], take: 200 }),
    attractionCategories: await tx.attraction_categories.findMany({ orderBy: [{ name: "asc" }, { id: "asc" }], take: 200 }),
  }), { isolationLevel: "RepeatableRead" });
}

export function listPlacesAdmin(
  actor: Actor,
  filters: { kind?: "HOTEL" | "RESTAURANT" | "ATTRACTION"; search?: string; skip: number; take: number },
) {
  admin(actor);
  return prisma.$transaction(async tx => {
    const where: Prisma.placesWhereInput = { kind: filters.kind };
    if (filters.search) {
      const matches = await tx.$queryRaw<{ id: number }[]>(Prisma.sql`
        SELECT p.id FROM places p WHERE LOCATE(LOWER(${filters.search}), LOWER(p.name)) > 0
      `);
      where.id = { in: matches.map(m => m.id) };
    }
    return {
      data: await tx.places.findMany({ where, include: adminPlaceInclude, orderBy: { id: "desc" }, skip: filters.skip, take: filters.take }),
      total: await tx.places.count({ where }),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export function createPlace(actor: Actor, input: z.infer<typeof placeCreateSchema>) {
  admin(actor);
  return transaction(async tx => {
    if (input.destinationId != null) requireFound(await tx.destinations.findUnique({ where: { id: input.destinationId } }), "Không tìm thấy điểm đến");
    if (input.kind === "ATTRACTION") requireFound(await tx.attraction_categories.findUnique({ where: { id: input.categoryId! } }), "Không tìm thấy danh mục điểm tham quan");
    const source = await tx.data_sources.findFirst({ where: { code: "admin_manual" } })
      ?? await tx.data_sources.findFirst({ orderBy: { id: "asc" } })
      ?? await tx.data_sources.create({ data: { code: "admin_manual", name: "TripMate Admin", base_url: "https://tripmate.local/admin" } });
    const place = await tx.places.create({
      data: {
        source_id: source.id,
        external_id: `admin-${randomUUID()}`,
        kind: input.kind,
        destination_id: input.destinationId ?? null,
        destination_origin: input.destinationId != null ? "SOURCE_FIELD" : "MISSING",
        name: input.name,
        slug: slugify(input.name),
        description: input.description ?? null,
        description_origin: input.description ? "SOURCE" : "MISSING",
        description_is_generated: false,
        address_full: input.addressFull ?? null,
        address_is_fallback: false,
        city_raw: input.cityRaw ?? null,
        province_raw: input.provinceRaw ?? null,
        district_raw: input.districtRaw ?? null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        website: input.website ?? null,
        opening_hours: input.openingHours ?? null,
        opening_hours_origin: input.openingHours ? "SOURCE" : "MISSING",
        opening_hours_is_demo: false,
        source_url: input.website ?? "https://tripmate.local/admin",
        crawled_at: new Date(),
      },
    });
    if (input.kind === "HOTEL") {
      await tx.hotel_details.create({
        data: {
          place_id: place.id,
          kind: "HOTEL",
          star_rating: input.starRating ?? null,
          total_room_count: input.totalRoomCount ?? null,
          floor_count: input.floorCount ?? null,
        },
      });
    } else if (input.kind === "RESTAURANT") {
      await tx.restaurant_details.create({
        data: {
          place_id: place.id,
          kind: "RESTAURANT",
          cuisine_text: input.cuisineText ?? null,
          average_cost_per_person: input.averageCostPerPerson ?? null,
          currency: input.averageCostPerPerson != null ? "VND" : null,
        },
      });
    } else {
      await tx.attraction_details.create({
        data: {
          place_id: place.id,
          kind: "ATTRACTION",
          category_id: input.categoryId!,
          ticket_price: input.ticketPrice ?? null,
          currency: input.ticketPrice != null ? "VND" : null,
          price_is_demo: input.priceIsDemo ?? false,
        },
      });
    }
    return tx.places.findUniqueOrThrow({ where: { id: place.id }, include: adminPlaceInclude });
  });
}

export function updatePlace(actor: Actor, placeId: number, input: z.infer<typeof placeUpdateSchema>) {
  admin(actor);
  return transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM places WHERE id = ${placeId} FOR UPDATE`;
    const existing = requireFound(await tx.places.findUnique({ where: { id: placeId } }), "Không tìm thấy địa điểm");
    if (input.kind && input.kind !== existing.kind) conflict("Không thể thay đổi loại dịch vụ của địa điểm");
    if (input.destinationId != null) requireFound(await tx.destinations.findUnique({ where: { id: input.destinationId } }), "Không tìm thấy điểm đến");
    if (existing.kind === "ATTRACTION" && input.categoryId != null) {
      requireFound(await tx.attraction_categories.findUnique({ where: { id: input.categoryId } }), "Không tìm thấy danh mục điểm tham quan");
    }
    await tx.places.update({
      where: { id: placeId },
      data: {
        destination_id: input.destinationId ?? null,
        destination_origin: input.destinationId != null ? "SOURCE_FIELD" : "MISSING",
        name: input.name,
        description: input.description ?? null,
        description_origin: input.description ? "SOURCE" : "MISSING",
        address_full: input.addressFull ?? null,
        city_raw: input.cityRaw ?? null,
        province_raw: input.provinceRaw ?? null,
        district_raw: input.districtRaw ?? null,
        latitude: input.latitude ?? null,
        longitude: input.longitude ?? null,
        website: input.website ?? null,
        opening_hours: input.openingHours ?? null,
        opening_hours_origin: input.openingHours ? "SOURCE" : "MISSING",
      },
    });
    if (existing.kind === "HOTEL") {
      await tx.hotel_details.update({
        where: { place_id: placeId },
        data: {
          star_rating: input.starRating ?? null,
          total_room_count: input.totalRoomCount ?? null,
          floor_count: input.floorCount ?? null,
        },
      });
    } else if (existing.kind === "RESTAURANT") {
      await tx.restaurant_details.update({
        where: { place_id: placeId },
        data: {
          cuisine_text: input.cuisineText ?? null,
          average_cost_per_person: input.averageCostPerPerson ?? null,
          currency: input.averageCostPerPerson != null ? "VND" : null,
        },
      });
    } else if (existing.kind === "ATTRACTION") {
      await tx.attraction_details.update({
        where: { place_id: placeId },
        data: {
          ...(input.categoryId != null ? { category_id: input.categoryId } : {}),
          ticket_price: input.ticketPrice ?? null,
          currency: input.ticketPrice != null ? "VND" : null,
          ...(input.priceIsDemo !== undefined ? { price_is_demo: input.priceIsDemo } : {}),
        },
      });
    }
    return tx.places.findUniqueOrThrow({ where: { id: placeId }, include: adminPlaceInclude });
  });
}

export function deletePlace(actor: Actor, placeId: number) {
  admin(actor);
  return transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM places WHERE id = ${placeId} FOR UPDATE`;
    const existing = requireFound(await tx.places.findUnique({ where: { id: placeId } }), "Không tìm thấy địa điểm");
    const [bookingsCount, tripItemsCount, roomCount, tableCount, scheduleCount, ticketCount] = await Promise.all([
      tx.booking_items.count({ where: { place_id: placeId } }),
      tx.trip_items.count({ where: { place_id: placeId } }),
      existing.kind === "HOTEL" ? tx.room_types.count({ where: { hotel_id: placeId } }) : 0,
      existing.kind === "RESTAURANT" ? tx.restaurant_tables.count({ where: { restaurant_id: placeId } }) : 0,
      existing.kind === "RESTAURANT" ? tx.restaurant_schedules.count({ where: { restaurant_id: placeId } }) : 0,
      existing.kind === "ATTRACTION" ? tx.ticket_types.count({ where: { attraction_id: placeId } }) : 0,
    ]);
    if (bookingsCount || tripItemsCount || roomCount || tableCount || scheduleCount || ticketCount) {
      conflict("Địa điểm đang có phòng, bàn, vé, booking hoặc lịch trình liên kết; không thể xóa");
    }
    if (existing.kind === "HOTEL") await tx.hotel_details.deleteMany({ where: { place_id: placeId } });
    else if (existing.kind === "RESTAURANT") await tx.restaurant_details.deleteMany({ where: { place_id: placeId } });
    else if (existing.kind === "ATTRACTION") await tx.attraction_details.deleteMany({ where: { place_id: placeId } });
    await tx.place_images.deleteMany({ where: { place_id: placeId } });
    await tx.place_contacts.deleteMany({ where: { place_id: placeId } });
    await tx.place_amenities.deleteMany({ where: { place_id: placeId } });
    await tx.data_quality_issues.deleteMany({ where: { place_id: placeId } });
    await tx.places.delete({ where: { id: placeId } });
    return { deleted: true };
  });
}

export function listRoomTypes(actor: Actor, hotelId: number | undefined, skip: number, take: number) {
  admin(actor);
  return prisma.$transaction(async tx => {
    const where = { hotel_id: hotelId };
    return {
      data: await tx.room_types.findMany({ where, skip, take, orderBy: { id: "desc" } }),
      total: await tx.room_types.count({ where }),
    };
  }, { isolationLevel: "RepeatableRead" });
}

export function saveRoomType(actor: Actor, input: z.infer<typeof roomTypeSchema>, id?: number) {
  admin(actor);
  return transaction(async tx => {
    requireFound(await tx.hotel_details.findUnique({ where: { place_id: input.hotelId } }), "Không tìm thấy khách sạn");
    const duplicate = await tx.room_types.findUnique({ where: { hotel_id_name: { hotel_id: input.hotelId, name: input.name } } });
    if (id) {
      const old = await lockRoom(tx, id);
      if (old.hotel_id !== input.hotelId) conflict("Không chuyển loại phòng sang khách sạn khác");
      if (duplicate && duplicate.id !== id) conflict("Tên loại phòng đã tồn tại trong khách sạn này");
      return tx.room_types.update({
        where: { id },
        data: {
          name: input.name,
          area_m2: input.areaM2 ?? null,
          max_adults: input.maxAdults ?? null,
          max_children: input.maxChildren ?? null,
          bed_type: input.bedType ?? null,
          view: input.view ?? null,
          reference_price: input.referencePrice ?? null,
          currency: input.referencePrice != null ? input.currency : null,
        },
      });
    }
    if (duplicate) conflict("Tên loại phòng đã tồn tại trong khách sạn này");
    return tx.room_types.create({
      data: {
        hotel_id: input.hotelId,
        name: input.name,
        slug: slugify(input.name),
        area_m2: input.areaM2 ?? null,
        max_adults: input.maxAdults ?? null,
        max_children: input.maxChildren ?? null,
        bed_type: input.bedType ?? null,
        view: input.view ?? null,
        reference_price: input.referencePrice ?? null,
        currency: input.referencePrice != null ? input.currency : null,
        price_is_demo: false,
      },
    });
  });
}

export function deleteRoomType(actor: Actor, id: number) {
  admin(actor);
  return transaction(async tx => {
    await lockRoom(tx, id);
    const [ratesCount, inventoryCount, bookingsCount] = await Promise.all([
      tx.room_rates.count({ where: { room_type_id: id } }),
      tx.room_inventory.count({ where: { room_type_id: id } }),
      tx.booking_items.count({ where: { room_type_id: id } }),
    ]);
    if (ratesCount || inventoryCount || bookingsCount) {
      conflict("Loại phòng đã có giá, tồn phòng hoặc booking; không thể xóa");
    }
    await tx.room_images.deleteMany({ where: { room_type_id: id } });
    await tx.room_types.delete({ where: { id } });
    return { deleted: true };
  });
}
