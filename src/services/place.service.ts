import { Prisma } from "@/generated/prisma/client";
import { clampRatingToFive } from "@/lib/rating";
import { prisma } from "@/lib/prisma";
import { getPlaceReviewStatsMap } from "@/services/engagement.service";

function normalizeSourceRating(value: Prisma.Decimal | null): Prisma.Decimal | null {
  if (value == null) return null;
  const clamped = clampRatingToFive(value.toString());
  if (clamped == null) return null;
  if (Number(value.toString()) > 5) return new Prisma.Decimal("5.00");
  return value;
}

export type PlaceKind = "HOTEL" | "RESTAURANT" | "ATTRACTION";
export const PLACE_SORT_VALUES = [
  "recommended",
  "price_asc",
  "price_desc",
  "rating_desc",
  "name_asc",
  "newest",
] as const;
export type PlaceSort = (typeof PLACE_SORT_VALUES)[number];

export type PlaceFilters = {
  page: number; limit: number; skip: number;
  search?: string; kind?: PlaceKind; city?: string; region?: string;
  destinationId?: number; stars?: number; categoryId?: number;
  sort?: PlaceSort;
};

const imageOrder = [{ is_default: "desc" }, { sort_order: "asc" }, { id: "asc" }] satisfies Prisma.place_imagesOrderByWithRelationInput[];

function todayVNDate(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function orderByClause(sort?: PlaceSort): Prisma.Sql {
  switch (sort) {
    case "recommended":
      return Prisma.sql`ORDER BY rating_is_null ASC, bayesian_score DESC, effective_review_count DESC, star_rank DESC, has_image DESC, p.id ASC`;
    case "price_asc":
      return Prisma.sql`ORDER BY price_is_null ASC, effective_price ASC, p.id ASC`;
    case "price_desc":
      return Prisma.sql`ORDER BY price_is_null ASC, effective_price DESC, p.id ASC`;
    case "rating_desc":
      return Prisma.sql`ORDER BY rating_is_null ASC, bayesian_score DESC, effective_rating DESC, effective_review_count DESC, p.id ASC`;
    case "name_asc":
      return Prisma.sql`ORDER BY p.name COLLATE utf8mb4_vi_0900_ai_ci ASC, p.name ASC, p.id ASC`;
    case "newest":
      return Prisma.sql`ORDER BY p.crawled_at DESC, p.id DESC`;
    default:
      return Prisma.sql`ORDER BY p.id ASC`;
  }
}

export async function listPlaces(filters: PlaceFilters) {
  const { data, total, priceMap } = await prisma.$transaction(async (tx) => {
    const todayStr = todayVNDate();
    const conditions: Prisma.Sql[] = [];
    if (filters.kind) conditions.push(Prisma.sql`p.kind = ${filters.kind}`);
    if (filters.destinationId !== undefined) {
      conditions.push(Prisma.sql`p.destination_id = ${filters.destinationId}`);
    }
    if (filters.stars !== undefined) {
      conditions.push(Prisma.sql`hd.star_rating = ${filters.stars}`);
    }
    if (filters.categoryId !== undefined) {
      conditions.push(Prisma.sql`ad.category_id = ${filters.categoryId}`);
    }
    if (filters.search) conditions.push(Prisma.sql`LOCATE(LOWER(${filters.search}), LOWER(p.name)) > 0`);
    if (filters.city) conditions.push(Prisma.sql`LOCATE(LOWER(${filters.city}), LOWER(p.city_raw)) > 0`);
    if (filters.region) conditions.push(Prisma.sql`(
      LOCATE(LOWER(${filters.region}), LOWER(p.city_raw)) > 0 OR
      LOCATE(LOWER(${filters.region}), LOWER(p.province_raw)) > 0 OR
      LOCATE(LOWER(${filters.region}), LOWER(p.district_raw)) > 0 OR
      LOCATE(LOWER(${filters.region}), LOWER(d.name)) > 0
    )`);

    const whereSql = conditions.length
      ? Prisma.sql`WHERE ${Prisma.join(conditions, " AND ")}`
      : Prisma.empty;

    const fromSql = Prisma.sql`
      FROM places p
      LEFT JOIN destinations d ON d.id = p.destination_id
      LEFT JOIN hotel_details hd ON hd.place_id = p.id
      LEFT JOIN restaurant_details rd ON rd.place_id = p.id
      LEFT JOIN attraction_details ad ON ad.place_id = p.id
      LEFT JOIN (
        SELECT rt.hotel_id, MIN(rr.price) AS min_rate
        FROM room_types rt
        JOIN room_rates rr ON rr.room_type_id = rt.id
        WHERE rr.price >= 0 AND rr.rate_date >= ${todayStr}
        GROUP BY rt.hotel_id
      ) hr_upcoming ON hr_upcoming.hotel_id = p.id
      LEFT JOIN (
        SELECT rt.hotel_id, MIN(rr.price) AS min_rate
        FROM room_types rt
        JOIN room_rates rr ON rr.room_type_id = rt.id
        WHERE rr.price >= 0
        GROUP BY rt.hotel_id
      ) hr_any ON hr_any.hotel_id = p.id
      LEFT JOIN (
        SELECT hotel_id, MIN(reference_price) AS min_ref
        FROM room_types
        WHERE reference_price IS NOT NULL AND reference_price >= 0
        GROUP BY hotel_id
      ) hrt ON hrt.hotel_id = p.id
      LEFT JOIN (
        SELECT attraction_id, MIN(price) AS min_ticket
        FROM ticket_types
        WHERE status = 'ACTIVE' AND price >= 0
        GROUP BY attraction_id
      ) att_t ON att_t.attraction_id = p.id
      LEFT JOIN (
        SELECT place_id, COUNT(*) AS cnt, AVG(rating) AS avg_rating
        FROM place_reviews
        WHERE status = 'VISIBLE'
        GROUP BY place_id
      ) pr ON pr.place_id = p.id
    `;

    const [countRow] = await tx.$queryRaw<{ total: bigint | number }[]>(Prisma.sql`
      SELECT COUNT(*) AS total
      ${fromSql}
      ${whereSql}
    `);
    const total = Number(countRow?.total ?? 0);

    if (total === 0) {
      return { data: [], total: 0, priceMap: new Map<number, number | null>() };
    }

    const effectivePriceExpr = Prisma.sql`
      CASE
        WHEN p.kind = 'HOTEL' THEN COALESCE(hr_upcoming.min_rate, hr_any.min_rate, hrt.min_ref)
        WHEN p.kind = 'RESTAURANT' THEN CASE WHEN rd.average_cost_per_person >= 0 THEN rd.average_cost_per_person ELSE NULL END
        WHEN p.kind = 'ATTRACTION' THEN COALESCE(att_t.min_ticket, CASE WHEN ad.ticket_price >= 0 THEN ad.ticket_price ELSE NULL END)
        ELSE NULL
      END
    `;
    const effectiveRatingExpr = Prisma.sql`LEAST(5, COALESCE(pr.avg_rating, p.source_rating))`;
    const effectiveReviewCountExpr = Prisma.sql`
      CASE
        WHEN COALESCE(pr.cnt, 0) > 0 THEN pr.cnt
        WHEN p.source_rating IS NOT NULL THEN GREATEST(COALESCE(p.source_review_count, 1), 1)
        ELSE 0
      END
    `;
    const bayesianScoreExpr = Prisma.sql`
      CASE
        WHEN ${effectiveRatingExpr} IS NULL THEN NULL
        ELSE ((${effectiveRatingExpr} * ${effectiveReviewCountExpr}) + (3.5 * 3)) / (${effectiveReviewCountExpr} + 3)
      END
    `;

    const ranked = await tx.$queryRaw<{ id: number; effective_price: unknown }[]>(Prisma.sql`
      SELECT
        p.id,
        ${effectivePriceExpr} AS effective_price,
        (${effectivePriceExpr} IS NULL) AS price_is_null,
        ${effectiveRatingExpr} AS effective_rating,
        (${effectiveRatingExpr} IS NULL) AS rating_is_null,
        ${effectiveReviewCountExpr} AS effective_review_count,
        ${bayesianScoreExpr} AS bayesian_score,
        COALESCE(hd.star_rating, 0) AS star_rank,
        EXISTS (SELECT 1 FROM place_images pi WHERE pi.place_id = p.id) AS has_image
      ${fromSql}
      ${whereSql}
      ${orderByClause(filters.sort)}
      LIMIT ${filters.limit} OFFSET ${filters.skip}
    `);

    if (ranked.length === 0) {
      return { data: [], total, priceMap: new Map<number, number | null>() };
    }

    const orderedIds = ranked.map((r) => r.id);
    const priceMap = new Map<number, number | null>(
      ranked.map((r) => [
        r.id,
        r.effective_price !== null && r.effective_price !== undefined
          ? Number(r.effective_price)
          : null,
      ]),
    );

    const rows = await tx.places.findMany({
      where: { id: { in: orderedIds } },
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

    const rowMap = new Map(rows.map((r) => [r.id, r]));
    const data = orderedIds
      .map((id) => rowMap.get(id))
      .filter((r): r is NonNullable<typeof r> => Boolean(r));

    return { data, total, priceMap };
  }, { isolationLevel: "RepeatableRead" });

  const reviewStats = await getPlaceReviewStatsMap(data.map((p) => p.id));

  return {
    data: data.map((place) => {
      const stats = reviewStats.get(place.id);
      return {
        ...place,
        source_rating: normalizeSourceRating(place.source_rating),
        thumbnail: place.place_images[0]?.url ?? null,
        review_count: stats?.totalReviews ?? 0,
        review_average: stats?.averageRating ?? null,
        representative_price: priceMap.get(place.id) ?? null,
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

export async function getPlace(id: number, kind?: PlaceKind) {
  const place = await prisma.places.findFirst({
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
  if (!place) return null;
  return {
    ...place,
    source_rating: normalizeSourceRating(place.source_rating),
  };
}
