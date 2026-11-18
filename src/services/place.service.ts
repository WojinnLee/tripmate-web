import { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { getPlaceReviewStatsMap } from "@/services/engagement.service";

export type PlaceKind = "HOTEL" | "RESTAURANT" | "ATTRACTION";
export type PlaceFilters = {
  page: number; limit: number; skip: number;
  search?: string; kind?: PlaceKind; city?: string; region?: string;
  destinationId?: number; stars?: number; categoryId?: number;
};

function buildWhere(filters: PlaceFilters): Prisma.placesWhereInput {
  return {
    kind: filters.kind,
    destination_id: filters.destinationId,
    hotel_details: filters.stars === undefined ? undefined : { is: { star_rating: filters.stars } },
    attraction_details: filters.categoryId === undefined ? undefined : { is: { category_id: filters.categoryId } },
  };
}

const imageOrder = [{ is_default: "desc" }, { sort_order: "asc" }, { id: "asc" }] satisfies Prisma.place_imagesOrderByWithRelationInput[];

export async function listPlaces(filters: PlaceFilters) {
  const { data, total } = await prisma.$transaction(async (tx) => {
    const where = buildWhere(filters);
    // Existing columns use utf8mb4_bin. Parameterized SQL finds only matching
    // IDs with case-insensitive, literal substring matching. Prisma still does
    // skip/take/count in MySQL; no records are paginated in JavaScript.
    const conditions: Prisma.Sql[] = [];
    if (filters.search) conditions.push(Prisma.sql`LOCATE(LOWER(${filters.search}), LOWER(p.name)) > 0`);
    if (filters.city) conditions.push(Prisma.sql`LOCATE(LOWER(${filters.city}), LOWER(p.city_raw)) > 0`);
    if (filters.region) conditions.push(Prisma.sql`(
      LOCATE(LOWER(${filters.region}), LOWER(p.city_raw)) > 0 OR
      LOCATE(LOWER(${filters.region}), LOWER(p.province_raw)) > 0 OR
      LOCATE(LOWER(${filters.region}), LOWER(p.district_raw)) > 0 OR
      LOCATE(LOWER(${filters.region}), LOWER(d.name)) > 0
    )`);
    if (conditions.length) {
      const matches = await tx.$queryRaw<{ id: number }[]>(Prisma.sql`
        SELECT p.id FROM places p LEFT JOIN destinations d ON d.id = p.destination_id
        WHERE ${Prisma.join(conditions, " AND ")}
      `);
      where.id = { in: matches.map((match) => match.id) };
    }
    const data = await tx.places.findMany({
      where, orderBy: { id: "asc" }, skip: filters.skip, take: filters.limit,
      include: {
        destinations: true,
        place_images: { orderBy: imageOrder, take: 1 },
        hotel_details: filters.kind === "HOTEL"
          ? {
              include: {
                room_types: {
                  where: { reference_price: { not: null } },
                  orderBy: { reference_price: "asc" },
                  take: 1,
                  select: { reference_price: true },
                },
              },
            }
          : false,
        restaurant_details: filters.kind === "RESTAURANT",
        attraction_details: filters.kind === "ATTRACTION"
          ? { include: { attraction_categories: true } } : false,
      },
    });
    const total = await tx.places.count({ where });
    return { data, total };
  }, { isolationLevel: "RepeatableRead" });

  const reviewStats = await getPlaceReviewStatsMap(data.map((p) => p.id));

  return {
    data: data.map((place) => {
      const stats = reviewStats.get(place.id);
      return {
        ...place,
        thumbnail: place.place_images[0]?.url ?? null,
        review_count: stats?.totalReviews ?? 0,
        review_average: stats?.averageRating ?? null,
      };
    }),
    pagination: {
      page: filters.page,
      limit: filters.limit,
      total,
      totalPages: Math.ceil(total / filters.limit),
    },
  };
}

export function getPlace(id: number, kind?: PlaceKind) {
  return prisma.places.findFirst({
    where: { id, kind },
    include: {
      destinations: true, data_sources: true,
      place_images: { orderBy: imageOrder },
      place_contacts: { orderBy: { id: "asc" } },
      place_amenities: { include: { amenities: true }, orderBy: { amenity_id: "asc" } },
      hotel_details: { include: { room_types: {
        orderBy: { id: "asc" }, include: { room_images: { orderBy: imageOrder } },
      } } },
      restaurant_details: true,
      attraction_details: { include: { attraction_categories: true } },
    },
  });
}
