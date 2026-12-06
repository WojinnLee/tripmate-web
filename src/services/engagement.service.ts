import { randomUUID } from "node:crypto";
import { ApiError, conflict, requireFound } from "@/lib/api/errors";
import { currentUser, type Actor } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";
import { clampRatingToFive } from "@/lib/rating";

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

export async function getPlaceReviewStatsMap(
  placeIds: number[],
): Promise<Map<number, { totalReviews: number; averageRating: number | null }>> {
  const result = new Map<number, { totalReviews: number; averageRating: number | null }>();
  if (placeIds.length === 0) return result;

  const grouped = await prisma.place_reviews.groupBy({
    by: ["place_id"],
    where: {
      place_id: { in: placeIds },
      status: "VISIBLE",
    },
    _count: { _all: true },
    _avg: { rating: true },
  });

  for (const row of grouped) {
    const count = row._count._all;
    const avg = row._avg.rating;
    const clampedAvg = count > 0 && avg != null ? clampRatingToFive(avg) : null;
    result.set(row.place_id, {
      totalReviews: count,
      averageRating: clampedAvg != null ? Number(clampedAvg.toFixed(1)) : null,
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

  const viewer = await currentUser();

  const [visibleRows, myRow, favoriteCount, viewerFavorite, eligibleBookings] = await Promise.all([
    prisma.place_reviews.findMany({
      where: { place_id: placeId, status: "VISIBLE" },
      include: {
        user: { select: { id: true, full_name: true, display_name: true, email: true } },
        booking: { select: { id: true, booking_code: true } },
      },
      orderBy: { created_at: "desc" },
    }),
    viewer
      ? prisma.place_reviews.findUnique({
          where: {
            place_id_user_id: { place_id: placeId, user_id: viewer.id },
          },
          include: {
            user: { select: { id: true, full_name: true, display_name: true, email: true } },
            booking: { select: { id: true, booking_code: true } },
          },
        })
      : Promise.resolve(null),
    prisma.user_favorites.count({
      where: { place_id: placeId },
    }),
    viewer
      ? prisma.user_favorites.findUnique({
          where: {
            user_id_place_id: { user_id: viewer.id, place_id: placeId },
          },
        })
      : Promise.resolve(null),
    viewer
      ? prisma.bookings.findMany({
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
        })
      : Promise.resolve([]),
  ]);

  const distribution: Record<1 | 2 | 3 | 4 | 5, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let sum = 0;
  for (const r of visibleRows) {
    const star = Math.min(5, Math.max(1, Math.round(r.rating))) as 1 | 2 | 3 | 4 | 5;
    distribution[star] += 1;
    sum += star;
  }

  const totalReviews = visibleRows.length;
  const averageRating = totalReviews > 0 ? Number((sum / totalReviews).toFixed(1)) : null;

  const mapReview = (r: NonNullable<typeof myRow>): StoredReview => ({
    id: r.id,
    placeId: r.place_id,
    userId: r.user_id,
    userName: r.user.display_name || r.user.full_name,
    userEmail: r.user.email,
    rating: Math.min(5, Math.max(1, Math.round(r.rating))),
    comment: r.comment,
    bookingId: r.booking_id,
    bookingCode: r.booking?.booking_code ?? null,
    verifiedBooking: r.verified_booking,
    status: r.status,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  });

  const myReview = myRow ? mapReview(myRow) : null;

  return {
    placeId: place.id,
    summary: {
      averageRating,
      totalReviews,
      distribution,
      sourceRating: clampRatingToFive(place.source_rating != null ? Number(place.source_rating) : null),
      sourceRatingScale: place.source_rating_scale != null ? Number(place.source_rating_scale) : null,
      sourceReviewCount: place.source_review_count ?? null,
    },
    favoriteCount,
    isFavorited: Boolean(viewerFavorite),
    myReview,
    eligibleBookings,
    reviews: visibleRows.map((r) => {
      const mapped = mapReview(r);
      return {
        id: mapped.id,
        userId: mapped.userId,
        userName: mapped.userName,
        rating: mapped.rating,
        comment: mapped.comment,
        bookingCode: mapped.bookingCode,
        verifiedBooking: mapped.verifiedBooking,
        status: mapped.status,
        createdAt: mapped.createdAt,
        updatedAt: mapped.updatedAt,
      };
    }),
  };
}

export async function upsertPlaceReview(
  actor: Actor,
  placeId: number,
  input: { rating: number; comment: string; bookingId?: number | null },
): Promise<StoredReview> {
  requireFound(
    await prisma.places.findUnique({ where: { id: placeId }, select: { id: true } }),
    "Không tìm thấy dịch vụ",
  );
  const user = requireFound(
    await prisma.users.findUnique({
      where: { id: actor.id },
      select: { id: true, full_name: true, display_name: true, email: true, status: true },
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

  const row = await prisma.place_reviews.upsert({
    where: {
      place_id_user_id: {
        place_id: placeId,
        user_id: actor.id,
      },
    },
    update: {
      rating: input.rating,
      comment: input.comment.trim(),
      booking_id: matchedBooking?.id ?? null,
      verified_booking: Boolean(matchedBooking),
      status: "VISIBLE",
    },
    create: {
      id: randomUUID(),
      place_id: placeId,
      user_id: actor.id,
      booking_id: matchedBooking?.id ?? null,
      rating: input.rating,
      comment: input.comment.trim(),
      verified_booking: Boolean(matchedBooking),
      status: "VISIBLE",
    },
  });

  return {
    id: row.id,
    placeId: row.place_id,
    userId: row.user_id,
    userName: user.display_name || user.full_name,
    userEmail: user.email,
    rating: row.rating,
    comment: row.comment,
    bookingId: row.booking_id,
    bookingCode: matchedBooking?.booking_code ?? null,
    verifiedBooking: row.verified_booking,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function deletePlaceReview(actor: Actor, placeId: number) {
  const existing = await prisma.place_reviews.findUnique({
    where: {
      place_id_user_id: {
        place_id: placeId,
        user_id: actor.id,
      },
    },
    select: { id: true },
  });
  if (!existing) {
    throw new ApiError(404, "NOT_FOUND", "Bạn chưa có đánh giá tại địa điểm này");
  }
  await prisma.place_reviews.delete({
    where: { id: existing.id },
  });
  return { deleted: true };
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

  const key = {
    user_id_place_id: {
      user_id: actor.id,
      place_id: placeId,
    },
  };

  const existing = await prisma.user_favorites.findUnique({
    where: key,
  });
  const currentlyFavorited = Boolean(existing);
  const nextState = explicitFavorite !== undefined ? explicitFavorite : !currentlyFavorited;

  if (nextState && !currentlyFavorited) {
    await prisma.user_favorites.create({
      data: {
        user_id: actor.id,
        place_id: placeId,
      },
    });
  } else if (!nextState && currentlyFavorited) {
    await prisma.user_favorites.deleteMany({
      where: {
        user_id: actor.id,
        place_id: placeId,
      },
    });
  }

  const favoriteCount = await prisma.user_favorites.count({
    where: { place_id: placeId },
  });

  return {
    placeId,
    isFavorited: nextState,
    favoriteCount,
  };
}

export async function listUserFavorites(actor: Actor) {
  const myFavs = await prisma.user_favorites.findMany({
    where: { user_id: actor.id },
    orderBy: { created_at: "desc" },
    include: {
      place: {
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
      },
    },
  });

  return myFavs.map((fav) => {
    const place = fav.place;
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
      favoritedAt: fav.created_at.toISOString(),
      href: `/services/${serviceSlug}/${place.id}`,
    };
  });
}

export async function adminListReviews(filters: {
  status?: string;
  kind?: string;
  search?: string;
}) {
  const [allReviews, totalFavorites] = await Promise.all([
    prisma.place_reviews.findMany({
      orderBy: { created_at: "desc" },
      include: {
        user: { select: { id: true, full_name: true, display_name: true, email: true } },
        booking: { select: { id: true, booking_code: true } },
        place: {
          select: {
            id: true,
            name: true,
            kind: true,
            destinations: { select: { name: true } },
          },
        },
      },
    }),
    prisma.user_favorites.count(),
  ]);

  const stats = {
    totalReviews: allReviews.length,
    visibleReviews: allReviews.filter((r) => r.status === "VISIBLE").length,
    hiddenReviews: allReviews.filter((r) => r.status === "HIDDEN").length,
    verifiedReviews: allReviews.filter((r) => r.verified_booking).length,
    totalFavorites,
  };

  const q = (filters.search ?? "").trim().toLowerCase();

  const enriched = allReviews
    .map((r) => {
      const userName = r.user.display_name || r.user.full_name;
      return {
        id: r.id,
        placeId: r.place_id,
        userId: r.user_id,
        userName,
        userEmail: r.user.email,
        rating: Math.min(5, Math.max(1, Math.round(r.rating))),
        comment: r.comment,
        bookingId: r.booking_id,
        bookingCode: r.booking?.booking_code ?? null,
        verifiedBooking: r.verified_booking,
        status: r.status as ReviewStatus,
        createdAt: r.created_at.toISOString(),
        updatedAt: r.updated_at.toISOString(),
        placeName: r.place.name,
        placeKind: r.place.kind as "HOTEL" | "RESTAURANT" | "ATTRACTION",
        destinationName: r.place.destinations?.name ?? null,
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
    });

  return {
    stats,
    data: enriched,
  };
}

export async function adminModerateReview(
  reviewId: string,
  action: { status?: ReviewStatus; remove?: boolean },
) {
  const existing = await prisma.place_reviews.findUnique({
    where: { id: reviewId },
    include: {
      user: { select: { id: true, full_name: true, display_name: true, email: true } },
      booking: { select: { id: true, booking_code: true } },
    },
  });
  if (!existing) {
    throw new ApiError(404, "NOT_FOUND", "Không tìm thấy đánh giá");
  }
  if (action.remove) {
    await prisma.place_reviews.delete({
      where: { id: reviewId },
    });
    return { deleted: true };
  }
  const updated = action.status
    ? await prisma.place_reviews.update({
        where: { id: reviewId },
        data: { status: action.status },
        include: {
          user: { select: { id: true, full_name: true, display_name: true, email: true } },
          booking: { select: { id: true, booking_code: true } },
        },
      })
    : existing;

  return {
    id: updated.id,
    placeId: updated.place_id,
    userId: updated.user_id,
    userName: updated.user.display_name || updated.user.full_name,
    userEmail: updated.user.email,
    rating: Math.min(5, Math.max(1, Math.round(updated.rating))),
    comment: updated.comment,
    bookingId: updated.booking_id,
    bookingCode: updated.booking?.booking_code ?? null,
    verifiedBooking: updated.verified_booking,
    status: updated.status as ReviewStatus,
    createdAt: updated.created_at.toISOString(),
    updatedAt: updated.updated_at.toISOString(),
  };
}
