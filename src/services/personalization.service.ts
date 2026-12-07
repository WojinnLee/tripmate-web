import { ApiError } from "@/lib/api/errors";
import { prisma } from "@/lib/prisma";
import { clampRatingToFive } from "@/lib/rating";
import {
  BUDGET_TIER_LABELS,
  BUDGET_TIERS,
  DEFAULT_TRAVEL_PREFERENCES,
  INTEREST_KEYWORDS,
  TRAVEL_DISLIKES,
  TRAVEL_GROUPS,
  TRAVEL_INTERESTS,
  TRAVEL_STYLES,
  type BudgetTier,
  type RecommendationMode,
  type TravelDislike,
  type TravelGroup,
  type TravelInterest,
  type TravelPreferences,
  type TravelPreferencesInput,
  type TravelStyle,
} from "@/lib/validations/personalization";
import { getPlaceReviewStatsMap } from "@/services/engagement.service";
import type { PlaceKind } from "@/services/place.service";

export type UserPersonalizationProfile = {
  userId: number | null;
  preferences: TravelPreferences;
  favoritePlaceIds: Set<number>;
  highRatedPlaceIds: Set<number>;
  avoidPlaceIds: Set<number>;
  preferredDestinationIds: Set<number>;
  preferredCategoryNames: Set<string>;
  inferredInterests: TravelInterest[];
  avgHotelStars: number | null;
  bookedCount: number;
  hasSignals: boolean;
};

export type ScorablePlace = {
  id: number;
  name: string;
  kind: PlaceKind;
  destinationId: number | null;
  description?: string | null;
  categoryName?: string | null;
  cuisineText?: string | null;
  starRating?: number | null;
  representativePrice?: number | null;
  effectiveRating?: number | null;
  effectiveReviewCount?: number;
};

export type ScoreOptions = {
  overrideInterests?: TravelInterest[];
  overrideBudgetTier?: BudgetTier;
  overrideDislikes?: TravelDislike[];
  extraText?: string;
  perActivityBudgetVnd?: number;
  singleDestination?: boolean;
};

export type PlaceScoreResult = {
  score: number;
  reasons: string[];
  excludedByLowRating: boolean;
};

function foldText(input: string): string {
  return input
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/gi, "d")
    .toLowerCase()
    .trim();
}

function parseEnumArray<T extends string>(
  raw: unknown,
  allowed: readonly T[],
): T[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<T>();
  for (const item of raw) {
    if (typeof item === "string" && (allowed as readonly string[]).includes(item)) {
      set.add(item as T);
    }
  }
  return [...set];
}

function parseDestinationIds(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  const set = new Set<number>();
  for (const item of raw) {
    if (typeof item === "number" && Number.isInteger(item) && item > 0) {
      set.add(item);
      if (set.size >= 5) break;
    }
  }
  return [...set];
}

function pickEnum<T extends string>(
  raw: string,
  allowed: readonly T[],
  fallback: T,
): T {
  return (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

function matchesInterestForPlace(
  interest: TravelInterest,
  kind: PlaceKind,
  haystack: string,
  starRating?: number | null,
): boolean {
  if (interest === "Ẩm thực") {
    if (kind === "RESTAURANT") return true;
    if (kind === "HOTEL") return false;
  }
  if (interest === "Nghỉ dưỡng" && kind === "HOTEL" && (starRating ?? 0) >= 4) {
    return true;
  }
  return INTEREST_KEYWORDS[interest].some((kw) => haystack.includes(kw));
}

function extractMatchingInterests(
  text: string,
  kind: PlaceKind,
  starRating?: number | null,
): TravelInterest[] {
  const lower = text.toLowerCase();
  const matched: TravelInterest[] = [];
  for (const interest of TRAVEL_INTERESTS) {
    if (matchesInterestForPlace(interest, kind, lower, starRating)) {
      matched.push(interest);
    }
  }
  return matched;
}

function bayesianScoreOf(rating: number | null, reviewCount: number): number {
  if (rating == null || !Number.isFinite(rating)) return 0;
  return (rating * reviewCount + 3.5 * 3) / (reviewCount + 3);
}

function evaluateBudgetFit(
  kind: PlaceKind,
  tier: BudgetTier,
  price: number | null,
  starRating: number | null,
): { delta: number; matched: boolean } {
  if (price == null && (kind !== "HOTEL" || starRating == null)) {
    return { delta: 0, matched: false };
  }

  if (kind === "HOTEL") {
    const isLux = (price != null && price >= 1_800_000) || (starRating != null && starRating >= 5);
    const isEco = (price != null && price <= 1_000_000) || (starRating != null && starRating <= 3 && (price == null || price < 1_400_000));
    const isMod = price != null ? price >= 700_000 && price <= 2_200_000 : starRating === 3 || starRating === 4;

    if (tier === "ECONOMY") return isEco ? { delta: 2.5, matched: true } : isLux ? { delta: -2.0, matched: false } : { delta: 0, matched: false };
    if (tier === "LUXURY") return isLux ? { delta: 2.5, matched: true } : isEco ? { delta: -2.0, matched: false } : { delta: 0, matched: false };
    return isMod ? { delta: 2.0, matched: true } : { delta: 0, matched: false };
  }

  if (price == null) return { delta: 0, matched: false };

  const thresholds =
    kind === "RESTAURANT"
      ? { ecoMax: 200_000, modMin: 150_000, modMax: 450_000, luxMin: 400_000 }
      : { ecoMax: 150_000, modMin: 100_000, modMax: 400_000, luxMin: 300_000 };

  if (tier === "ECONOMY") {
    return price <= thresholds.ecoMax
      ? { delta: 2.5, matched: true }
      : price >= thresholds.luxMin
        ? { delta: -1.5, matched: false }
        : { delta: 0, matched: false };
  }
  if (tier === "LUXURY") {
    return price >= thresholds.luxMin
      ? { delta: 2.5, matched: true }
      : price <= thresholds.ecoMax * 0.6
        ? { delta: -1.0, matched: false }
        : { delta: 0, matched: false };
  }
  return price >= thresholds.modMin && price <= thresholds.modMax
    ? { delta: 2.0, matched: true }
    : { delta: 0, matched: false };
}

export async function getUserTravelPreferences(
  userId: number,
): Promise<TravelPreferences> {
  const row = await prisma.user_travel_preferences.findUnique({
    where: { user_id: userId },
  });
  if (!row) return { ...DEFAULT_TRAVEL_PREFERENCES };

  return {
    preferredInterests: parseEnumArray(row.preferred_interests, TRAVEL_INTERESTS),
    travelStyle: pickEnum(row.travel_style, TRAVEL_STYLES, "Cân bằng"),
    defaultGroup: pickEnum(row.default_group, TRAVEL_GROUPS, "Cặp đôi"),
    budgetTier: pickEnum(row.budget_tier, BUDGET_TIERS, "MODERATE"),
    dislikes: parseEnumArray(row.dislikes, TRAVEL_DISLIKES),
    preferredDestinationIds: parseDestinationIds(row.preferred_destination_ids),
    isConfigured: true,
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function upsertUserTravelPreferences(
  userId: number,
  input: TravelPreferencesInput,
): Promise<TravelPreferences> {
  const preferredInterests = [...new Set(input.preferredInterests)];
  const dislikes = [...new Set(input.dislikes)];
  const preferredDestinationIds = [...new Set(input.preferredDestinationIds ?? [])].slice(0, 5);

  if (preferredDestinationIds.length > 0) {
    const existing = await prisma.destinations.findMany({
      where: { id: { in: preferredDestinationIds } },
      select: { id: true },
    });
    if (existing.length !== preferredDestinationIds.length) {
      throw new ApiError(400, "INVALID_INPUT", "Điểm đến yêu thích không tồn tại");
    }
  }

  const row = await prisma.user_travel_preferences.upsert({
    where: { user_id: userId },
    update: {
      preferred_interests: preferredInterests,
      travel_style: input.travelStyle,
      default_group: input.defaultGroup,
      budget_tier: input.budgetTier,
      dislikes,
      preferred_destination_ids: preferredDestinationIds,
    },
    create: {
      user_id: userId,
      preferred_interests: preferredInterests,
      travel_style: input.travelStyle,
      default_group: input.defaultGroup,
      budget_tier: input.budgetTier,
      dislikes,
      preferred_destination_ids: preferredDestinationIds,
    },
  });

  return {
    preferredInterests,
    travelStyle: row.travel_style as TravelStyle,
    defaultGroup: row.default_group as TravelGroup,
    budgetTier: row.budget_tier as BudgetTier,
    dislikes,
    preferredDestinationIds,
    isConfigured: true,
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function buildUserPersonalizationProfile(
  userId?: number | null,
): Promise<UserPersonalizationProfile> {
  if (!userId) {
    return {
      userId: null,
      preferences: { ...DEFAULT_TRAVEL_PREFERENCES },
      favoritePlaceIds: new Set(),
      highRatedPlaceIds: new Set(),
      avoidPlaceIds: new Set(),
      preferredDestinationIds: new Set(),
      preferredCategoryNames: new Set(),
      inferredInterests: [],
      avgHotelStars: null,
      bookedCount: 0,
      hasSignals: false,
    };
  }

  const placeSummarySelect = {
    id: true,
    kind: true,
    destination_id: true,
    name: true,
    description: true,
    hotel_details: { select: { star_rating: true } },
    restaurant_details: { select: { cuisine_text: true } },
    attraction_details: {
      select: { attraction_categories: { select: { name: true } } },
    },
  } as const;

  const [preferences, favorites, reviews, bookings] = await Promise.all([
    getUserTravelPreferences(userId),
    prisma.user_favorites.findMany({
      where: { user_id: userId },
      select: { place: { select: placeSummarySelect } },
    }),
    prisma.place_reviews.findMany({
      where: { user_id: userId },
      select: { rating: true, place: { select: placeSummarySelect } },
    }),
    prisma.bookings.findMany({
      where: { user_id: userId, status: { in: ["CONFIRMED", "COMPLETED"] } },
      select: {
        items: { select: { place: { select: placeSummarySelect } } },
      },
      take: 30,
      orderBy: { created_at: "desc" },
    }),
  ]);

  const favoritePlaceIds = new Set<number>();
  const highRatedPlaceIds = new Set<number>();
  const avoidPlaceIds = new Set<number>();
  const preferredDestinationIds = new Set<number>(preferences.preferredDestinationIds);
  const preferredCategoryNames = new Set<string>();
  const inferredSet = new Set<TravelInterest>();
  const starSamples: number[] = [];

  const absorbPositivePlace = (
    p: (typeof favorites)[number]["place"],
  ) => {
    if (p.destination_id != null) preferredDestinationIds.add(p.destination_id);
    const cat = p.attraction_details?.attraction_categories.name ?? p.restaurant_details?.cuisine_text;
    if (cat) preferredCategoryNames.add(cat.trim().toLowerCase());
    if (p.kind === "HOTEL" && p.hotel_details?.star_rating != null) {
      starSamples.push(p.hotel_details.star_rating);
    }
    const text = [p.name, p.description ?? "", cat ?? ""].join(" ");
    for (const interest of extractMatchingInterests(
      text,
      p.kind as PlaceKind,
      p.hotel_details?.star_rating,
    )) {
      inferredSet.add(interest);
    }
  };

  for (const fav of favorites) {
    favoritePlaceIds.add(fav.place.id);
    absorbPositivePlace(fav.place);
  }

  for (const rev of reviews) {
    if (rev.rating >= 4) {
      highRatedPlaceIds.add(rev.place.id);
      absorbPositivePlace(rev.place);
    } else if (rev.rating <= 2) {
      avoidPlaceIds.add(rev.place.id);
    }
  }

  let bookedCount = 0;
  for (const booking of bookings) {
    for (const item of booking.items) {
      bookedCount++;
      absorbPositivePlace(item.place);
    }
  }

  const avgHotelStars =
    starSamples.length > 0
      ? starSamples.reduce((sum, s) => sum + s, 0) / starSamples.length
      : null;

  const hasSignals =
    preferences.isConfigured ||
    favoritePlaceIds.size > 0 ||
    highRatedPlaceIds.size > 0 ||
    avoidPlaceIds.size > 0 ||
    bookedCount > 0;

  return {
    userId,
    preferences,
    favoritePlaceIds,
    highRatedPlaceIds,
    avoidPlaceIds,
    preferredDestinationIds,
    preferredCategoryNames,
    inferredInterests: [...inferredSet],
    avgHotelStars,
    bookedCount,
    hasSignals,
  };
}

export function scorePlaceForProfile(
  place: ScorablePlace,
  profile: UserPersonalizationProfile,
  options: ScoreOptions = {},
): PlaceScoreResult {
  const haystack = [
    place.name,
    place.description ?? "",
    place.categoryName ?? "",
    place.cuisineText ?? "",
  ]
    .join(" ")
    .toLowerCase();
  const foldedHay = foldText(haystack);

  let score = 0;
  const reasons: string[] = [];

  // 1. Explicit + Inferred Interest Match
  const explicitInterests =
    options.overrideInterests ?? profile.preferences.preferredInterests;
  let explicitMatches = 0;
  for (const interest of explicitInterests) {
    if (matchesInterestForPlace(interest, place.kind, haystack, place.starRating)) {
      if (explicitMatches < 3) score += 3.0;
      explicitMatches++;
      reasons.push(`Hợp gu ${interest}`);
    }
  }

  let inferredMatches = 0;
  for (const interest of profile.inferredInterests) {
    if (explicitInterests.includes(interest)) continue;
    if (matchesInterestForPlace(interest, place.kind, haystack, place.starRating)) {
      if (inferredMatches < 3) score += 1.5;
      inferredMatches++;
      if (explicitMatches === 0) reasons.push("Phù hợp sở thích của bạn");
    }
  }

  if (options.extraText?.trim()) {
    const tokens = options.extraText
      .toLowerCase()
      .split(/[\s,.;:!?/]+/)
      .filter((t) => t.length >= 3)
      .slice(0, 12);
    let tokenBonus = 0;
    for (const token of tokens) {
      if (haystack.includes(token) && tokenBonus < 3) {
        score += 1.0;
        tokenBonus++;
      }
    }
  }

  // 2. Favorite Boost
  if (profile.favoritePlaceIds.has(place.id)) {
    score += 6.0;
    reasons.unshift("Từ danh sách Yêu thích");
  }

  // 3. Behavior Affinity (high rating, category, destination, hotel star tier)
  if (profile.highRatedPlaceIds.has(place.id)) {
    score += 3.0;
    reasons.push("Bạn đã đánh giá cao");
  }

  const placeCat = (place.categoryName ?? place.cuisineText ?? "").trim().toLowerCase();
  if (placeCat && profile.preferredCategoryNames.has(placeCat)) {
    score += 2.5;
    reasons.push("Tương đồng nơi bạn thích");
  }

  if (
    !options.singleDestination &&
    place.destinationId != null &&
    profile.preferredDestinationIds.has(place.destinationId)
  ) {
    score += 2.0;
    reasons.push("Thuộc điểm đến bạn quan tâm");
  }

  if (
    place.kind === "HOTEL" &&
    profile.avgHotelStars != null &&
    place.starRating != null &&
    Math.abs(place.starRating - profile.avgHotelStars) <= 1
  ) {
    score += 1.5;
  }

  // 4. Budget Fit
  const budgetTier = options.overrideBudgetTier ?? profile.preferences.budgetTier;
  if (profile.preferences.isConfigured || options.overrideBudgetTier) {
    const budgetCheck = evaluateBudgetFit(
      place.kind,
      budgetTier,
      place.representativePrice ?? null,
      place.starRating ?? null,
    );
    score += budgetCheck.delta;
    if (budgetCheck.matched) {
      reasons.push(`Phù hợp ngân sách ${BUDGET_TIER_LABELS[budgetTier]}`);
    }
  }

  if (
    options.perActivityBudgetVnd &&
    options.perActivityBudgetVnd > 0 &&
    place.representativePrice != null &&
    place.representativePrice <= options.perActivityBudgetVnd
  ) {
    score += 1.5;
  }

  // 5. Smoothed Bayesian Rating
  score += bayesianScoreOf(place.effectiveRating ?? null, place.effectiveReviewCount ?? 0) * 0.8;

  // 6. Dislikes & Low-rating Penalty
  const excludedByLowRating = profile.avoidPlaceIds.has(place.id);
  if (excludedByLowRating) {
    score -= 15.0;
  }

  const dislikes = options.overrideDislikes ?? profile.preferences.dislikes;
  const avoidsNoiseOrCrowds = dislikes.some(
    (d) => d === "Tránh chỗ quá đông đúc" || d === "Tránh nơi ồn ào",
  );
  if (avoidsNoiseOrCrowds) {
    if (/cho dem|bar|pub|cong vien nuoc|3d|karaoke|club/.test(foldedHay)) {
      score -= 4.0;
    } else if (
      /cafe|ca phe|gallery|doi|thac|ho|chua|vuon|museum|bao tang|resort|spa/.test(
        foldedHay,
      )
    ) {
      score += 1.5;
      reasons.push("Không gian yên tĩnh");
    }
  }

  return {
    score: Number(score.toFixed(2)),
    reasons: [...new Set(reasons)].slice(0, 2),
    excludedByLowRating,
  };
}

function serviceSlugOf(kind: PlaceKind): "hotels" | "restaurants" | "attractions" {
  if (kind === "HOTEL") return "hotels";
  if (kind === "RESTAURANT") return "restaurants";
  return "attractions";
}

function todayVNMidnight(): Date {
  const iso = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
  return new Date(`${iso}T00:00:00.000Z`);
}

export async function getPersonalizedRecommendations(
  userId: number | null,
  options: { limit?: number; kind?: PlaceKind; destinationId?: number } = {},
) {
  const limit = Math.min(12, Math.max(1, options.limit ?? 6));
  const today = todayVNMidnight();

  const [profile, rows] = await Promise.all([
    buildUserPersonalizationProfile(userId),
    prisma.places.findMany({
      where: {
        ...(options.kind ? { kind: options.kind } : {}),
        ...(options.destinationId ? { destination_id: options.destinationId } : {}),
      },
      select: {
        id: true,
        name: true,
        kind: true,
        destination_id: true,
        description: true,
        city_raw: true,
        province_raw: true,
        district_raw: true,
        address_full: true,
        source_rating: true,
        source_review_count: true,
        source_url: true,
        destinations: { select: { name: true } },
        place_images: {
          orderBy: [{ is_default: "desc" }, { sort_order: "asc" }, { id: "asc" }],
          take: 1,
          select: { url: true },
        },
        hotel_details: {
          select: {
            star_rating: true,
            room_types: {
              select: {
                reference_price: true,
                rates: {
                  where: { rate_date: { gte: today }, price: { gte: 0 } },
                  orderBy: { price: "asc" },
                  take: 1,
                  select: { price: true },
                },
              },
            },
          },
        },
        restaurant_details: {
          select: { cuisine_text: true, average_cost_per_person: true },
        },
        attraction_details: {
          select: {
            ticket_price: true,
            attraction_categories: { select: { name: true } },
            ticket_types: {
              where: { status: "ACTIVE", price: { gte: 0 } },
              orderBy: { price: "asc" },
              take: 1,
              select: { price: true },
            },
          },
        },
      },
      orderBy: { id: "asc" },
    }),
  ]);

  const reviewStats = await getPlaceReviewStatsMap(rows.map((r) => r.id));

  const candidates = rows.map((row) => {
    const kind = row.kind as PlaceKind;
    const stats = reviewStats.get(row.id);
    const normalizedSourceRating = clampRatingToFive(
      row.source_rating != null ? Number(row.source_rating) : null,
    );
    const effectiveRating =
      stats && stats.totalReviews > 0 && stats.averageRating != null
        ? stats.averageRating
        : normalizedSourceRating;
    const effectiveReviewCount =
      stats && stats.totalReviews > 0
        ? stats.totalReviews
        : normalizedSourceRating != null
          ? Math.max(row.source_review_count ?? 1, 1)
          : 0;

    let representativePrice: number | null = null;
    if (kind === "HOTEL" && row.hotel_details) {
      const ratePrices = row.hotel_details.room_types.flatMap((rt) =>
        rt.rates.map((r) => Number(r.price)),
      );
      const refPrices = row.hotel_details.room_types
        .map((rt) => (rt.reference_price != null ? Number(rt.reference_price) : null))
        .filter((v): v is number => v !== null && v >= 0);
      const pool = ratePrices.length > 0 ? ratePrices : refPrices;
      representativePrice = pool.length > 0 ? Math.min(...pool) : null;
    } else if (kind === "RESTAURANT" && row.restaurant_details?.average_cost_per_person != null) {
      const avg = Number(row.restaurant_details.average_cost_per_person);
      representativePrice = avg >= 0 ? avg : null;
    } else if (kind === "ATTRACTION" && row.attraction_details) {
      const activeTicket = row.attraction_details.ticket_types[0];
      if (activeTicket) {
        representativePrice = Number(activeTicket.price);
      } else if (row.attraction_details.ticket_price != null) {
        const tp = Number(row.attraction_details.ticket_price);
        representativePrice = tp >= 0 ? tp : null;
      }
    }

    const categoryName = row.attraction_details?.attraction_categories.name ?? null;
    const cuisineText = row.restaurant_details?.cuisine_text ?? null;
    const starRating = row.hotel_details?.star_rating ?? null;
    const bayesian = bayesianScoreOf(effectiveRating, effectiveReviewCount);
    const thumbnail = row.place_images[0]?.url ?? null;

    const scoreResult = profile.hasSignals
      ? scorePlaceForProfile(
          {
            id: row.id,
            name: row.name,
            kind,
            destinationId: row.destination_id,
            description: row.description,
            categoryName,
            cuisineText,
            starRating,
            representativePrice,
            effectiveRating,
            effectiveReviewCount,
          },
          profile,
          { singleDestination: options.destinationId !== undefined },
        )
      : {
          score: Number(bayesian.toFixed(2)),
          reasons: ["Được đánh giá cao trên TripMate"],
          excludedByLowRating: false,
        };

    const service = serviceSlugOf(kind);

    return {
      kind,
      bayesian,
      effectiveReviewCount,
      hasImage: Boolean(thumbnail),
      scoreResult,
      item: {
        id: row.id,
        name: row.name,
        kind,
        service,
        detailHref: `/services/${service}/${row.id}`,
        thumbnail,
        description: row.description,
        city_raw: row.city_raw,
        province_raw: row.province_raw,
        district_raw: row.district_raw,
        address_full: row.address_full,
        source_rating: normalizedSourceRating,
        source_review_count: row.source_review_count,
        review_count: stats?.totalReviews ?? 0,
        review_average: stats?.averageRating ?? null,
        representative_price: representativePrice,
        source_url: row.source_url,
        destinations: row.destinations,
        hotel_details: row.hotel_details
          ? {
              star_rating: row.hotel_details.star_rating,
              room_types: row.hotel_details.room_types.map((rt) => ({
                reference_price:
                  rt.reference_price != null ? Number(rt.reference_price) : null,
              })),
            }
          : null,
        restaurant_details: row.restaurant_details
          ? {
              cuisine_text: row.restaurant_details.cuisine_text,
              average_cost_per_person:
                row.restaurant_details.average_cost_per_person != null
                  ? Number(row.restaurant_details.average_cost_per_person)
                  : null,
            }
          : null,
        attraction_details: row.attraction_details
          ? {
              ticket_price:
                row.attraction_details.ticket_price != null
                  ? Number(row.attraction_details.ticket_price)
                  : null,
              attraction_categories: row.attraction_details.attraction_categories,
            }
          : null,
        score: scoreResult.score,
        reasons:
          scoreResult.reasons.length > 0
            ? scoreResult.reasons
            : [profile.hasSignals ? "Phù hợp trải nghiệm tổng hợp" : "Được đánh giá cao trên TripMate"],
      },
    };
  });

  const eligible = profile.hasSignals
    ? candidates.filter((c) => !c.scoreResult.excludedByLowRating)
    : candidates;
  const pool = eligible.length >= limit ? eligible : candidates;

  pool.sort(
    (a, b) =>
      b.scoreResult.score - a.scoreResult.score ||
      b.bayesian - a.bayesian ||
      b.effectiveReviewCount - a.effectiveReviewCount ||
      Number(b.hasImage) - Number(a.hasImage) ||
      a.item.id - b.item.id,
  );

  // Mix HOTEL / RESTAURANT / ATTRACTION evenly when no specific kind is requested.
  let selected: typeof pool = [];
  if (options.kind || pool.length <= limit) {
    selected = pool.slice(0, limit);
  } else {
    const maxPerKind = Math.ceil(limit / 2);
    const kindCounts = new Map<PlaceKind, number>();
    const overflow: typeof pool = [];
    for (const entry of pool) {
      if (selected.length >= limit) break;
      const count = kindCounts.get(entry.kind) ?? 0;
      if (count < maxPerKind) {
        selected.push(entry);
        kindCounts.set(entry.kind, count + 1);
      } else {
        overflow.push(entry);
      }
    }
    for (const entry of overflow) {
      if (selected.length >= limit) break;
      selected.push(entry);
    }
  }

  const mode: RecommendationMode = profile.hasSignals
    ? "PERSONALIZED"
    : "COLD_START";

  return {
    mode,
    profileSummary: profile.hasSignals
      ? {
          interests: profile.preferences.preferredInterests,
          inferredInterests: profile.inferredInterests,
          budgetTier: profile.preferences.budgetTier,
          travelStyle: profile.preferences.travelStyle,
          defaultGroup: profile.preferences.defaultGroup,
          dislikes: profile.preferences.dislikes,
          favoriteCount: profile.favoritePlaceIds.size,
          highRatedCount: profile.highRatedPlaceIds.size,
          avoidCount: profile.avoidPlaceIds.size,
          bookedCount: profile.bookedCount,
        }
      : null,
    items: selected.map((s) => s.item),
  };
}
