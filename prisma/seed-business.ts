import dotenv from "dotenv";
dotenv.config({ path: [".env.local", ".env"], quiet: true });

async function main() {
  if (!process.argv.includes("--demo")) throw new Error("Explicit --demo is required; these are configured academic demo prices, not supplier prices.");
  const { prisma } = await import("../src/lib/prisma");
  const { date, dbDate, dateString } = await import("../src/lib/validations/business");
  try {
    const start = date.parse(process.env.SEED_START_DATE ?? new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
    const result = await prisma.$transaction(async tx => {
      const room = await tx.room_types.findFirst({ orderBy: { id: "asc" } });
      const restaurant = await tx.restaurant_details.findFirst({ orderBy: { place_id: "asc" } });
      const attraction = await tx.attraction_details.findFirst({ orderBy: { place_id: "asc" } });
      if (!room || !restaurant || !attraction) throw new Error("V1 catalog fixtures missing");
      const table = await tx.restaurant_tables.upsert({ where: { restaurant_id_table_code: { restaurant_id: restaurant.place_id, table_code: "DEMO-B01" } }, create: { restaurant_id: restaurant.place_id, table_code: "DEMO-B01", capacity: 4 }, update: {} });
      for (let weekday = 0; weekday < 7; weekday++) await tx.restaurant_schedules.upsert({ where: { restaurant_id_weekday: { restaurant_id: restaurant.place_id, weekday } }, create: { restaurant_id: restaurant.place_id, weekday, open_minute: 540, close_minute: 1320, max_duration: 120 }, update: {} });
      const ticket = await tx.ticket_types.upsert({ where: { attraction_id_name: { attraction_id: attraction.place_id, name: "Vé người lớn — dữ liệu đồ án" } }, create: { attraction_id: attraction.place_id, name: "Vé người lớn — dữ liệu đồ án", description: "Giá nghiệp vụ minh họa được cấu hình rõ ràng, không phải báo giá nhà cung cấp.", price: "100000", currency: "VND" }, update: {} });
      for (let i = 0; i < 30; i++) {
        const day = new Date(dbDate(start).getTime() + i * 86400000);
        await tx.room_rates.upsert({ where: { room_type_id_rate_date: { room_type_id: room.id, rate_date: day } }, create: { room_type_id: room.id, rate_date: day, price: "1000000", currency: "VND" }, update: {} });
        await tx.room_inventory.upsert({ where: { room_type_id_inventory_date: { room_type_id: room.id, inventory_date: day } }, create: { room_type_id: room.id, inventory_date: day, total_rooms: 2 }, update: {} });
        await tx.ticket_inventory.upsert({ where: { ticket_type_id_inventory_date: { ticket_type_id: ticket.id, inventory_date: day } }, create: { ticket_type_id: ticket.id, inventory_date: day, total_quantity: 10 }, update: {} });
      }
      return { hotelId: room.hotel_id, roomTypeId: room.id, restaurantId: restaurant.place_id, tableId: table.id, attractionId: attraction.place_id, ticketTypeId: ticket.id, startDate: start, lastDate: dateString(new Date(dbDate(start).getTime() + 29 * 86400000)) };
    }, { timeout: 30000 });
    console.log(JSON.stringify({ demo: true, ...result }));
  } finally { await prisma.$disconnect(); }
}
main().catch(() => { console.error("Business seed failed. Use --demo, check date/configuration; credentials suppressed."); process.exitCode = 1; });
