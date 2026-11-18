import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { ApiError, conflict, requireFound } from "@/lib/api/errors";
import { currentUser, type Actor } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

export type ReviewStatus = "VISIBLE" | "HIDDEN";

export type StoredReview = {
  id: string;
  placeId: number;
  userId: number;
  userName: string;
  userEmail: string;
  rating: number;
  comment: string;
  bookingId: number | null;
  bookingCode: string | null;
  verifiedBooking: boolean;
  status: ReviewStatus;
  createdAt: string;
  updatedAt: string;
};

export type StoredFavorite = {
  userId: number;
  placeId: number;
  createdAt: string;
};

type EngagementData = {
  reviews: StoredReview[];
  favorites: StoredFavorite[];
};

const defaultDemoReviews: StoredReview[] = [
  {
    id: "demo-rev-1",
    placeId: 1,
    userId: 0,
    userName: "Nguyễn Minh Anh",
    userEmail: "minhanh@tripmate.vn",
    rating: 5,
    comment:
      "Phòng nghỉ sạch sẽ, tầm nhìn thoáng và vị trí thuận tiện để di chuyển ra các điểm tham quan chính. Nhân viên lễ tân hỗ trợ nhận phòng rất nhanh.",
    bookingId: null,
    bookingCode: "TM-DEMO-H01",
    verifiedBooking: true,
    status: "VISIBLE",
    createdAt: "2026-11-01T09:30:00.000Z",
    updatedAt: "2026-11-01T09:30:00.000Z",
  },
  {
    id: "demo-rev-2",
    placeId: 1,
    userId: 0,
    userName: "Trần Quốc Bảo",
    userEmail: "quocbao@tripmate.vn",
    rating: 4,
    comment:
      "Không gian yên tĩnh, phù hợp cho chuyến đi gia đình. Bữa sáng đa dạng và khu vực gửi xe rộng rãi.",
    bookingId: null,
    bookingCode: null,
    verifiedBooking: false,
    status: "VISIBLE",
    createdAt: "2026-11-03T14:15:00.000Z",
    updatedAt: "2026-11-03T14:15:00.000Z",
  },
  {
    id: "demo-rev-3",
    placeId: 51,
    userId: 0,
    userName: "Lê Thu Hà",
    userEmail: "thuha@tripmate.vn",
    rating: 5,
    comment:
      "Món ăn đậm vị địa phương, nguyên liệu tươi và lên món nhanh. Đặt bàn trước qua TripMate giúp nhóm mình có sẵn chỗ ngồi đẹp vào giờ cao điểm.",
    bookingId: null,
    bookingCode: "TM-DEMO-R51",
    verifiedBooking: true,
    status: "VISIBLE",
    createdAt: "2026-11-02T12:45:00.000Z",
    updatedAt: "2026-11-02T12:45:00.000Z",
  },
  {
    id: "demo-rev-4",
    placeId: 151,
    userId: 0,
    userName: "Phạm Hoàng Nam",
    userEmail: "hoangnam@tripmate.vn",
    rating: 5,
    comment:
      "Điểm tham quan rất đáng trải nghiệm trong lịch trình. Mua vé trước giúp tiết kiệm thời gian xếp hàng và chủ động sắp xếp giờ đi.",
    bookingId: null,
    bookingCode: "TM-DEMO-A151",
    verifiedBooking: true,
    status: "VISIBLE",
    createdAt: "2026-11-04T08:20:00.000Z",
    updatedAt: "2026-11-04T08:20:00.000Z",
  },
];

function storeFilePath(): string {
  const rawDb = process.env.DATABASE_NAME || "default";
  const safeDb = rawDb.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.resolve(process.cwd(), ".local", `engagement-${safeDb}.json`);
}

let writeChain: Promise<unknown> = Promise.resolve();

function withStoreLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = writeChain.then(fn, fn);
  writeChain = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

async function readStore(): Promise<EngagementData> {
  const file = storeFilePath();
  try {
    const text = await readFile(file, "utf8");
    const parsed = JSON.parse(text) as Partial<EngagementData>;
    return {
      reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [...defaultDemoReviews],
      favorites: Array.isArray(parsed.favorites) ? parsed.favorites : [],
    };
  } catch {
    return {
      reviews: [...defaultDemoReviews],
      favorites: [],
    };
  }
}

async function writeStore(data: EngagementData): Promise<void> {
  const file = storeFilePath();
  const dir = path.dirname(file);
  await mkdir(dir, { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(temp, JSON.stringify(data, null, 2), "utf8");
  await rename(temp, file);
}

export async function getPlaceReviewStatsMap(
  placeIds: number[],
): Promise<Map<number, { totalReviews: number; averageRating: number | null }>> {
  const result = new Map<number, { totalReviews: number; averageRating: number | null }>();
  if (placeIds.length === 0) return result;
  const idSet = new Set(placeIds);
  const store = await readStore();
  const buckets = new Map<number, { count: number; sum: number }>();
  for (const r of store.reviews) {
    if (r.status !== "VISIBLE" || !idSet.has(r.placeId)) continue;
    const star = Math.min(5, Math.max(1, Math.round(r.rating)));
    const bucket = buckets.get(r.placeId) ?? { count: 0, sum: 0 };
    bucket.count += 1;
    bucket.sum += star;
    buckets.set(r.placeId, bucket);
  }
  for (const [placeId, bucket] of buckets.entries()) {
    result.set(placeId, {
      totalReviews: bucket.count,
      averageRating:
        bucket.count > 0 ? Number((bucket.sum / bucket.count).toFixed(1)) : null,
    });
  }
  return result;
}

export async function getPlaceEngagement(placeId: number) {
  const place = requireFound(
    await prisma.places.findUnique({
      where: { id: placeId },
      select: {
        id: true,
        name: true,
        kind: true,
        source_rating: true,
        source_rating_scale: true,
        source_review_count: true,
      },
    }),
    "Không tìm thấy dịch vụ",
  );

  const [viewer, store] = await Promise.all([currentUser(), readStore()]);

  const visibleReviews = store.reviews
    .filter((r) => r.placeId === placeId && r.status === "VISIBLE")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const myReview = viewer
    ? store.reviews.find((r) => r.placeId === placeId && r.userId === viewer.id) ?? null
    : null;

  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  for (const r of visibleReviews) {
    const star = Math.min(5, Math.max(1, Math.round(r.rating))) as 1 | 2 | 3 | 4 | 5;
    distribution[star] += 1;
    sum += star;
  }

  const totalReviews = visibleReviews.length;
  const averageRating = totalReviews > 0 ? Number((sum / totalReviews).toFixed(1)) : null;

  const favoriteCount = store.favorites.filter((f) => f.placeId === placeId).length;
  const isFavorited = viewer
    ? store.favorites.some((f) => f.placeId === placeId && f.userId === viewer.id)
    : false;

  let eligibleBookings: { id: number; booking_code: string; status: string }[] = [];
  if (viewer) {
    eligibleBookings = await prisma.bookings.findMany({
      where: {
        user_id: viewer.id,
        status: { in: ["CONFIRMED", "COMPLETED"] },
        items: { some: { place_id: placeId } },
      },
      select: {
        id: true,
        booking_code: true,
        status: true,
      },
      orderBy: { created_at: "desc" },
      take: 20,
    });
  }

  return {
    placeId: place.id,
    summary: {
      averageRating,
      totalReviews,
      distribution,
      sourceRating: place.source_rating != null ? Number(place.source_rating) : null,
      sourceRatingScale: place.source_rating_scale != null ? Number(place.source_rating_scale) : null,
      sourceReviewCount: place.source_review_count ?? null,
    },
    favoriteCount,
    isFavorited,
    myReview,
    eligibleBookings,
    reviews: visibleReviews.map((r) => ({
      id: r.id,
      userId: r.userId,
      userName: r.userName,
      rating: r.rating,
      comment: r.comment,
      bookingCode: r.bookingCode,
      verifiedBooking: r.verifiedBooking,
      status: r.status,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    })),
  };
}

export async function upsertPlaceReview(
  actor: Actor,
  placeId: number,
  input: { rating: number; comment: string; bookingId?: number | null },
) {
  requireFound(
    await prisma.places.findUnique({ where: { id: placeId }, select: { id: true } }),
    "Không tìm thấy dịch vụ",
  );
  const user = requireFound(
    await prisma.users.findUnique({
      where: { id: actor.id },
      select: { id: true, full_name: true, email: true, status: true },
    }),
  );
  if (user.status !== "ACTIVE") {
    throw new ApiError(403, "FORBIDDEN", "Tài khoản đã bị vô hiệu hóa");
  }

  let matchedBooking: { id: number; booking_code: string } | null = null;
  if (input.bookingId) {
    const found = await prisma.bookings.findFirst({
      where: {
        id: input.bookingId,
        user_id: actor.id,
        status: { in: ["CONFIRMED", "COMPLETED"] },
        items: { some: { place_id: placeId } },
      },
      select: { id: true, booking_code: true },
    });
    if (!found) {
      conflict("Đơn đặt dịch vụ được chọn không thuộc địa điểm này hoặc chưa được xác nhận");
    }
    matchedBooking = found;
  } else {
    matchedBooking = await prisma.bookings.findFirst({
      where: {
        user_id: actor.id,
        status: { in: ["CONFIRMED", "COMPLETED"] },
        items: { some: { place_id: placeId } },
      },
      select: { id: true, booking_code: true },
      orderBy: { created_at: "desc" },
    });
  }

  return withStoreLock(async () => {
    const store = await readStore();
    const now = new Date().toISOString();
    const existingIdx = store.reviews.findIndex(
      (r) => r.placeId === placeId && r.userId === actor.id,
    );

    if (existingIdx >= 0) {
      const existing = store.reviews[existingIdx];
      const updated: StoredReview = {
        ...existing,
        userName: user.full_name,
        userEmail: user.email,
        rating: input.rating,
        comment: input.comment.trim(),
        bookingId: matchedBooking?.id ?? null,
        bookingCode: matchedBooking?.booking_code ?? null,
        verifiedBooking: Boolean(matchedBooking),
        status: "VISIBLE",
        updatedAt: now,
      };
      store.reviews[existingIdx] = updated;
      await writeStore(store);
      return updated;
    }

    const created: StoredReview = {
      id: randomUUID(),
      placeId,
      userId: actor.id,
      userName: user.full_name,
      userEmail: user.email,
      rating: input.rating,
      comment: input.comment.trim(),
      bookingId: matchedBooking?.id ?? null,
      bookingCode: matchedBooking?.booking_code ?? null,
      verifiedBooking: Boolean(matchedBooking),
      status: "VISIBLE",
      createdAt: now,
      updatedAt: now,
    };
    store.reviews.unshift(created);
    await writeStore(store);
    return created;
  });
}

export async function deletePlaceReview(actor: Actor, placeId: number) {
  return withStoreLock(async () => {
    const store = await readStore();
    const idx = store.reviews.findIndex(
      (r) => r.placeId === placeId && r.userId === actor.id,
    );
    if (idx < 0) {
      throw new ApiError(404, "NOT_FOUND", "Bạn chưa có đánh giá tại địa điểm này");
    }
    store.reviews.splice(idx, 1);
    await writeStore(store);
    return { deleted: true };
  });
}

export async function toggleUserFavorite(
  actor: Actor,
  placeId: number,
  explicitFavorite?: boolean,
) {
  requireFound(
    await prisma.places.findUnique({ where: { id: placeId }, select: { id: true } }),
    "Không tìm thấy địa điểm",
  );

  return withStoreLock(async () => {
    const store = await readStore();
    const idx = store.favorites.findIndex(
      (f) => f.userId === actor.id && f.placeId === placeId,
    );
    const currentlyFavorited = idx >= 0;
    const nextState = explicitFavorite !== undefined ? explicitFavorite : !currentlyFavorited;

    if (nextState && !currentlyFavorited) {
      store.favorites.unshift({
        userId: actor.id,
        placeId,
        createdAt: new Date().toISOString(),
      });
      await writeStore(store);
    } else if (!nextState && currentlyFavorited) {
      store.favorites.splice(idx, 1);
      await writeStore(store);
    }

    const favoriteCount = store.favorites.filter((f) => f.placeId === placeId).length;
    return {
      placeId,
      isFavorited: nextState,
      favoriteCount,
    };
  });
}

export async function listUserFavorites(actor: Actor) {
  const store = await readStore();
  const myFavs = store.favorites
    .filter((f) => f.userId === actor.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  if (!myFavs.length) return [];

  const placeIds = myFavs.map((f) => f.placeId);
  const places = await prisma.places.findMany({
    where: { id: { in: placeIds } },
    select: {
      id: true,
      name: true,
      kind: true,
      address_full: true,
      latitude: true,
      longitude: true,
      destinations: { select: { id: true, name: true } },
      place_images: {
        orderBy: [{ is_default: "desc" }, { sort_order: "asc" }, { id: "asc" }],
        take: 1,
        select: { url: true },
      },
      hotel_details: { select: { star_rating: true } },
    },
  });

  const placeMap = new Map(places.map((p) => [p.id, p]));

  return myFavs
    .map((fav) => {
      const place = placeMap.get(fav.placeId);
      if (!place) return null;
      const serviceSlug =
        place.kind === "HOTEL"
          ? "hotels"
          : place.kind === "RESTAURANT"
            ? "restaurants"
            : "attractions";
      return {
        placeId: place.id,
        name: place.name,
        kind: place.kind as "HOTEL" | "RESTAURANT" | "ATTRACTION",
        address: place.address_full,
        destinationName: place.destinations?.name ?? null,
        starRating: place.hotel_details?.star_rating ?? null,
        thumbnail: place.place_images[0]?.url ?? null,
        latitude: place.latitude != null ? Number(place.latitude) : null,
        longitude: place.longitude != null ? Number(place.longitude) : null,
        favoritedAt: fav.createdAt,
        href: `/services/${serviceSlug}/${place.id}`,
      };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

export async function adminListReviews(filters: {
  status?: string;
  kind?: string;
  search?: string;
}) {
  const store = await readStore();
  const placeIds = [...new Set(store.reviews.map((r) => r.placeId))];
  const places = placeIds.length
    ? await prisma.places.findMany({
        where: { id: { in: placeIds } },
        select: {
          id: true,
          name: true,
          kind: true,
          destinations: { select: { name: true } },
        },
      })
    : [];
  const placeMap = new Map(places.map((p) => [p.id, p]));

  const stats = {
    totalReviews: store.reviews.length,
    visibleReviews: store.reviews.filter((r) => r.status === "VISIBLE").length,
    hiddenReviews: store.reviews.filter((r) => r.status === "HIDDEN").length,
    verifiedReviews: store.reviews.filter((r) => r.verifiedBooking).length,
    totalFavorites: store.favorites.length,
  };

  const q = (filters.search ?? "").trim().toLowerCase();

  const enriched = store.reviews
    .map((r) => {
      const place = placeMap.get(r.placeId);
      return {
        ...r,
        placeName: place?.name ?? `Địa điểm #${r.placeId}`,
        placeKind: (place?.kind ?? "ATTRACTION") as "HOTEL" | "RESTAURANT" | "ATTRACTION",
        destinationName: place?.destinations?.name ?? null,
      };
    })
    .filter((item) => {
      if (filters.status && filters.status !== "ALL" && item.status !== filters.status) {
        return false;
      }
      if (filters.kind && filters.kind !== "ALL" && item.placeKind !== filters.kind) {
        return false;
      }
      if (q) {
        const hay = `${item.placeName} ${item.userName} ${item.userEmail} ${item.comment} ${
          item.bookingCode ?? ""
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    stats,
    data: enriched,
  };
}

export async function adminModerateReview(
  reviewId: string,
  action: { status?: ReviewStatus; remove?: boolean },
) {
  return withStoreLock(async () => {
    const store = await readStore();
    const idx = store.reviews.findIndex((r) => r.id === reviewId);
    if (idx < 0) {
      throw new ApiError(404, "NOT_FOUND", "Không tìm thấy đánh giá");
    }
    if (action.remove) {
      store.reviews.splice(idx, 1);
      await writeStore(store);
      return { deleted: true };
    }
    if (action.status) {
      store.reviews[idx] = {
        ...store.reviews[idx],
        status: action.status,
        updatedAt: new Date().toISOString(),
      };
      await writeStore(store);
    }
    return store.reviews[idx];
  });
}
