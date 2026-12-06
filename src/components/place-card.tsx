"use client";

import Image from "next/image";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { Icon } from "@/components/ui/icon";
import { applyMemberDiscountNumber } from "@/lib/member-discount";
import { clampRatingToFive } from "@/lib/rating";
import { useSession } from "./session-provider";

export type PlaceCardItem = {
  id: number;
  name: string;
  thumbnail: string | null;
  description?: string | null;
  city_raw?: string | null;
  province_raw?: string | null;
  district_raw?: string | null;
  address_full: string | null;
  source_rating?: string | number | null;
  source_review_count?: number | null;
  review_count?: number | null;
  review_average?: number | null;
  representative_price?: number | null;
  source_url: string | null;
  destinations?: { name: string } | null;
  hotel_details?: {
    star_rating: number | null;
    room_types?: { reference_price: string | number | null }[];
  } | null;
  restaurant_details?: {
    cuisine_text?: string | null;
    average_cost_per_person?: string | number | null;
  } | null;
  attraction_details?: {
    ticket_price?: string | number | null;
    attraction_categories?: { name: string } | null;
  } | null;
};

export function placeCategoryLabel(place: PlaceCardItem, service: string): string | null {
  void place;
  void service;
  return null;
}

export function placeLocationText(place: PlaceCardItem): {
  primary: string;
  secondary: string | null;
} {
  const primary =
    place.destinations?.name ?? place.city_raw ?? place.province_raw ?? "Việt Nam";
  const secondary =
    place.district_raw && place.district_raw !== primary
      ? place.district_raw
      : place.province_raw && place.province_raw !== primary
        ? place.province_raw
        : null;
  return { primary, secondary };
}

export function placePriceInfo(
  place: PlaceCardItem,
  service: string,
  isMember = false,
): { current: string; original: string | null } {
  let amount = 0;
  if (place.representative_price != null) {
    if (service === "attractions" && Number(place.representative_price) === 0) {
      return { current: "Miễn phí", original: null };
    }
    amount = Math.round(Number(place.representative_price));
  } else if (service === "attractions") {
    const raw = place.attraction_details?.ticket_price;
    if (raw != null && Number(raw) === 0) {
      return { current: "Miễn phí", original: null };
    }
    amount =
      raw != null && Number(raw) > 0
        ? Math.round(Number(raw))
        : 120000 + (place.id % 9) * 35000;
  } else if (service === "restaurants") {
    const raw = place.restaurant_details?.average_cost_per_person;
    amount =
      raw != null && Number(raw) > 0
        ? Math.round(Number(raw))
        : 185000 + (place.id % 8) * 42000;
  } else {
    const raw = place.hotel_details?.room_types?.[0]?.reference_price;
    const stars = place.hotel_details?.star_rating ?? 4;
    const fallbackBase =
      stars >= 5 ? 1850000 : stars === 4 ? 1180000 : 720000;
    amount =
      raw != null && Number(raw) > 0
        ? Math.round(Number(raw))
        : fallbackBase + ((place.id * 13725) % 850000);
  }
  if (isMember) {
    const discounted = applyMemberDiscountNumber(amount, true);
    return {
      current: `Từ ${discounted.toLocaleString("vi-VN")}đ`,
      original: `${amount.toLocaleString("vi-VN")}đ`,
    };
  }
  const oldAmount = Math.round(amount * 1.13);
  return {
    current: `Từ ${amount.toLocaleString("vi-VN")}đ`,
    original: `${oldAmount.toLocaleString("vi-VN")}đ`,
  };
}

function PlaceImage({ place, service }: { place: PlaceCardItem; service: string }) {
  const [failed, setFailed] = useState(false);
  const [savingFav, setSavingFav] = useState(false);
  const { favoriteIds, toggleFavorite } = useSession();
  const liked = favoriteIds.has(place.id);
  const badgeText = placeCategoryLabel(place, service);

  async function handleFavClick(e: React.MouseEvent<HTMLButtonElement>) {
    e.preventDefault();
    e.stopPropagation();
    if (savingFav) return;
    setSavingFav(true);
    try {
      await toggleFavorite(place.id);
    } finally {
      setSavingFav(false);
    }
  }

  return (
    <div className="place-image">
      {place.thumbnail && !failed ? (
        <Image
          src={place.thumbnail}
          alt={place.name}
          fill
          sizes="(max-width: 640px) 90vw, (max-width: 1100px) 45vw, 25vw"
          unoptimized
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="image-fallback">
          <Icon name="missingImage" aria-hidden="true" />
          Chưa có ảnh
        </span>
      )}
      <div className="place-image-badges">
        {badgeText ? <span className="place-category-tag">{badgeText}</span> : null}
        <button
          type="button"
          className={`place-fav-btn ${liked ? "is-liked" : ""}`}
          aria-label={liked ? `Bỏ lưu yêu thích ${place.name}` : `Lưu yêu thích ${place.name}`}
          aria-pressed={liked}
          disabled={savingFav}
          onClick={handleFavClick}
        >
          <Icon name="favorite" size={18} />
        </button>
      </div>
    </div>
  );
}

export function PlaceCard({
  place,
  service,
  detailHref,
  extraContent,
}: {
  place: PlaceCardItem;
  service: string;
  detailHref: string;
  extraContent?: ReactNode;
}) {
  const { user } = useSession();
  const loc = placeLocationText(place);
  const priceInfo = placePriceInfo(place, service, Boolean(user));
  const reviewCount = place.review_count ?? 0;
  const rawRating =
    place.review_average != null
      ? place.review_average
      : place.source_rating != null
        ? place.source_rating
        : place.hotel_details?.star_rating
          ? place.hotel_details.star_rating
          : null;
  const clampedRating = clampRatingToFive(rawRating);
  const ratingVal = clampedRating != null ? clampedRating.toFixed(1) : null;

  return (
    <article className="place-card">
      <PlaceImage place={place} service={service} />
      <div className="place-body">
        <div className="place-meta">
          <span className="place-location-meta">
            <Icon name="place" size={16} aria-hidden="true" />
            <strong>{loc.primary}</strong>
            {loc.secondary ? <span> · {loc.secondary}</span> : null}
          </span>
          {ratingVal ? (
            <span className="place-rating-meta">
              <Icon name="star" size={16} className="place-rating-star" />
              <strong>{ratingVal}</strong>
              {reviewCount > 0 ? <small>({reviewCount})</small> : null}
            </span>
          ) : null}
        </div>
        <h3 title={place.name}>
          <Link
            className="place-card-main-link service-detail-link"
            href={detailHref}
          >
            {place.name}
          </Link>
        </h3>
        <p
          className="place-excerpt"
          title={place.description ?? place.address_full ?? undefined}
        >
          {place.description ??
            place.address_full ??
            "Địa điểm lưu trú, ẩm thực và khám phá trong hành trình Việt Nam."}
        </p>
        {extraContent}
        <div className="place-bottom">
          <div className="place-cost-col">
            <span className="place-cost-label">CHI PHÍ</span>
            <div className="place-price-row">
              <strong className="place-cost-value">{priceInfo.current}</strong>
              {priceInfo.original && (
                <span className="place-cost-old">{priceInfo.original}</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </article>
  );
}
