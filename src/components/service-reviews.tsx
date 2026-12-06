"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api, messageOf, peekApi, RequestError } from "@/lib/client-api";
import { formatTripDate } from "@/lib/trip-display";
import { useSession } from "./session-provider";
import { Icon } from "./ui/icon";
import { CatLoader } from "./ui/cat-loader";
import { useMinLoading } from "./ui/min-loading";

export type PlaceEngagementData = {
  placeId: number;
  summary: {
    averageRating: number | null;
    totalReviews: number;
    distribution: Record<"1" | "2" | "3" | "4" | "5", number>;
    sourceRating: number | null;
    sourceRatingScale: number | null;
    sourceReviewCount: number | null;
  };
  favoriteCount: number;
  isFavorited: boolean;
  myReview: {
    id: string;
    rating: number;
    comment: string;
    bookingId: number | null;
    bookingCode: string | null;
    verifiedBooking: boolean;
    status: "VISIBLE" | "HIDDEN";
    updatedAt: string;
  } | null;
  eligibleBookings: {
    id: number;
    booking_code: string;
    status: string;
  }[];
  reviews: {
    id: string;
    userId: number;
    userName: string;
    rating: number;
    comment: string;
    bookingCode: string | null;
    verifiedBooking: boolean;
    status: "VISIBLE" | "HIDDEN";
    createdAt: string;
    updatedAt: string;
  }[];
};

export type EngagementSummarySync = {
  averageRating: number | null;
  totalReviews: number;
  isFavorited: boolean;
  favoriteCount: number;
  sourceRating: number | null;
  sourceRatingScale: number | null;
  sourceReviewCount: number | null;
};

type AspectFilter = "ALL" | "LOCATION" | "VALUE" | "SERVICE";

const aspectMatchers: Record<Exclude<AspectFilter, "ALL">, { label: string; pattern: RegExp }> = {
  LOCATION: {
    label: "Vị trí đẹp",
    pattern: /vị trí|di chuyển|trung tâm|tầm nhìn|view|gần|thuận tiện|yên tĩnh|không gian/i,
  },
  VALUE: {
    label: "Đáng giá tiền",
    pattern: /giá|tiết kiệm|hợp lý|xứng đáng|đáng|tuyệt vời|rẻ|ưu đãi/i,
  },
  SERVICE: {
    label: "Dịch vụ tốt",
    pattern: /nhân viên|phục vụ|lễ tân|nhanh|nhiệt tình|sạch|tươi|ngon|hỗ trợ|chủ động/i,
  },
};

const ratingLabels: Record<number, string> = {
  1: "Chưa hài lòng",
  2: "Tạm ổn",
  3: "Khá tốt",
  4: "Rất tốt",
  5: "Tuyệt vời",
};

const avatarPalettes = [
  { bg: "#edf2ff", color: "#244ed6" },
  { bg: "#ecfdf5", color: "#15803d" },
  { bg: "#fff7ed", color: "#c2410c" },
  { bg: "#f3e8ff", color: "#7e22ce" },
  { bg: "#e0f2fe", color: "#0369a1" },
];

function avatarStyle(name: string) {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) | 0;
  }
  const tone = avatarPalettes[Math.abs(hash) % avatarPalettes.length];
  return { backgroundColor: tone.bg, color: tone.color };
}

function initialOf(name: string): string {
  const parts = name.trim().split(/\s+/);
  const last = parts[parts.length - 1] || name;
  return (last[0] || "T").toUpperCase();
}

export function ServiceReviewsSection({
  placeId,
  placeName,
  onRequireAuth,
  favoriteSync,
  onEngagementChange,
}: {
  placeId: number;
  placeName: string;
  onRequireAuth: () => void;
  favoriteSync?: { isFavorited: boolean; favoriteCount: number } | null;
  onEngagementChange?: (sync: EngagementSummarySync) => void;
}) {
  const { user, setUser, syncFavorite } = useSession();
  const [data, setData] = useState<PlaceEngagementData | null>(
    () => peekApi<PlaceEngagementData>(`/api/places/${placeId}/reviews`) ?? null,
  );
  const [loadedKey, setLoadedKey] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  // Collapsed review form state (hidden from main flow by default)
  const [formOpen, setFormOpen] = useState(false);

  // Filter state
  const [starFilter, setStarFilter] = useState<number | "ALL">("ALL");
  const [aspectFilter, setAspectFilter] = useState<AspectFilter>("ALL");
  const [verifiedOnly, setVerifiedOnly] = useState(false);

  // Form fields
  const [rating, setRating] = useState<number>(5);
  const [comment, setComment] = useState("");
  const [bookingId, setBookingId] = useState<string>("");
  const [formInitializedFor, setFormInitializedFor] = useState<string>("");

  const formHeadingRef = useRef<HTMLHeadingElement>(null);
  const onEngagementChangeRef = useRef(onEngagementChange);

  useEffect(() => {
    onEngagementChangeRef.current = onEngagementChange;
  }, [onEngagementChange]);

  const requestKey = `${placeId}:${user?.id ?? "anon"}:${reloadKey}`;
  const loading = useMinLoading(loadedKey !== requestKey && !data);

  useEffect(() => {
    const controller = new AbortController();
    api<PlaceEngagementData>(`/api/places/${placeId}/reviews`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res);
        setError("");
        setLoadedKey(requestKey);
        onEngagementChangeRef.current?.({
          averageRating: res.summary.averageRating,
          totalReviews: res.summary.totalReviews,
          isFavorited: res.isFavorited,
          favoriteCount: res.favoriteCount,
          sourceRating: res.summary.sourceRating,
          sourceRatingScale: res.summary.sourceRatingScale,
          sourceReviewCount: res.summary.sourceReviewCount,
        });
        const syncKey = `${placeId}:${user?.id ?? "anon"}:${res.myReview?.updatedAt ?? "none"}`;
        if (formInitializedFor !== syncKey) {
          if (res.myReview) {
            setRating(res.myReview.rating);
            setComment(res.myReview.comment);
            setBookingId(res.myReview.bookingId ? String(res.myReview.bookingId) : "");
          } else {
            setRating(5);
            setComment("");
            setBookingId(
              res.eligibleBookings[0]?.id ? String(res.eligibleBookings[0].id) : "",
            );
          }
          setFormInitializedFor(syncKey);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(messageOf(cause));
          setLoadedKey(requestKey);
        }
      });
    return () => controller.abort();
  }, [placeId, user?.id, reloadKey, formInitializedFor, requestKey]);

  const effectiveIsFavorited = favoriteSync ? favoriteSync.isFavorited : Boolean(data?.isFavorited);
  const effectiveFavoriteCount = favoriteSync ? favoriteSync.favoriteCount : (data?.favoriteCount ?? 0);

  async function handleToggleFavorite() {
    if (!user) {
      onRequireAuth();
      return;
    }
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const res = await api<{ placeId: number; isFavorited: boolean; favoriteCount: number }>(
        "/api/favorites",
        {
          method: "POST",
          body: JSON.stringify({
            placeId,
            favorite: !effectiveIsFavorited,
          }),
        },
      );
      syncFavorite(placeId, res.isFavorited);
      setData((prev) =>
        prev
          ? {
            ...prev,
            isFavorited: res.isFavorited,
            favoriteCount: res.favoriteCount,
          }
          : prev,
      );
      if (data) {
        onEngagementChangeRef.current?.({
          averageRating: data.summary.averageRating,
          totalReviews: data.summary.totalReviews,
          isFavorited: res.isFavorited,
          favoriteCount: res.favoriteCount,
          sourceRating: data.summary.sourceRating,
          sourceRatingScale: data.summary.sourceRatingScale,
          sourceReviewCount: data.summary.sourceReviewCount,
        });
      }
      setNotice(
        res.isFavorited
          ? `Đã lưu "${placeName}" vào danh sách yêu thích.`
          : `Đã bỏ "${placeName}" khỏi danh sách yêu thích.`,
      );
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) {
        setUser(null);
        onRequireAuth();
        return;
      }
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  function handleToggleWriteForm() {
    if (!user) {
      onRequireAuth();
      return;
    }
    setFormOpen((open) => {
      const next = !open;
      if (next) {
        requestAnimationFrame(() => formHeadingRef.current?.focus());
      }
      return next;
    });
  }

  async function handleSubmitReview(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!user) {
      onRequireAuth();
      return;
    }
    if (busy) return;
    const trimmed = comment.trim();
    if (trimmed.length < 5) {
      setError("Vui lòng nhập nhận xét tối thiểu 5 ký tự.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/places/${placeId}/reviews`, {
        method: "POST",
        body: JSON.stringify({
          rating,
          comment: trimmed,
          bookingId: bookingId ? Number(bookingId) : null,
        }),
      });
      setNotice(
        data?.myReview
          ? "Đã cập nhật đánh giá của bạn."
          : "Cảm ơn bạn đã gửi đánh giá cho dịch vụ này.",
      );
      setFormOpen(false);
      setReloadKey((k) => k + 1);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) {
        setUser(null);
        onRequireAuth();
        return;
      }
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  async function handleDeleteMyReview() {
    if (!user || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/places/${placeId}/reviews`, {
        method: "DELETE",
      });
      setComment("");
      setRating(5);
      setNotice("Đã xóa đánh giá của bạn.");
      setFormOpen(false);
      setReloadKey((k) => k + 1);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) {
        setUser(null);
        onRequireAuth();
        return;
      }
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  }

  const summary = data?.summary;
  const totalReviews = summary?.totalReviews ?? 0;

  const filteredReviews = useMemo(() => {
    if (!data) return [];
    return data.reviews.filter((rev) => {
      if (starFilter !== "ALL" && Math.round(rev.rating) !== starFilter) return false;
      if (verifiedOnly && !rev.verifiedBooking) return false;
      if (aspectFilter !== "ALL" && !aspectMatchers[aspectFilter].pattern.test(rev.comment)) {
        return false;
      }
      return true;
    });
  }, [data, starFilter, verifiedOnly, aspectFilter]);

  const verifiedCount = useMemo(
    () => (data ? data.reviews.filter((r) => r.verifiedBooking).length : 0),
    [data],
  );

  const aspectCounts = useMemo(() => {
    if (!data) return { LOCATION: 0, VALUE: 0, SERVICE: 0 };
    return {
      LOCATION: data.reviews.filter((r) => aspectMatchers.LOCATION.pattern.test(r.comment)).length,
      VALUE: data.reviews.filter((r) => aspectMatchers.VALUE.pattern.test(r.comment)).length,
      SERVICE: data.reviews.filter((r) => aspectMatchers.SERVICE.pattern.test(r.comment)).length,
    };
  }, [data]);

  function resetFilters() {
    setStarFilter("ALL");
    setAspectFilter("ALL");
    setVerifiedOnly(false);
  }

  return (
    <section
      className="booking-card service-reviews-card"
      aria-labelledby="service-reviews-title"
    >
      <div className="booking-row-top">
        <div>
          <h2 id="service-reviews-title">Đánh giá từ khách hàng</h2>
          <p className="booking-meta">
            Trải nghiệm thực tế từ cộng đồng TripMate giúp bạn quyết định nhanh hơn.
          </p>
        </div>
        <div className="review-header-actions">
          <button
            type="button"
            className={`button ${effectiveIsFavorited ? "primary" : "secondary"} favorite-toggle-btn`}
            disabled={busy}
            aria-pressed={effectiveIsFavorited}
            onClick={handleToggleFavorite}
          >
            <Icon name="favorite" size={18} />
            <span>
              {effectiveIsFavorited ? "Đã lưu yêu thích" : "Lưu yêu thích"}
              {effectiveFavoriteCount > 0 ? ` (${effectiveFavoriteCount})` : ""}
            </span>
          </button>
          <button
            type="button"
            className={`button ${formOpen ? "secondary" : "primary"} review-write-toggle`}
            aria-expanded={formOpen}
            onClick={handleToggleWriteForm}
          >
            <Icon name="edit" size={18} />
            <span>
              {formOpen
                ? "Đóng khung đánh giá"
                : data?.myReview
                  ? "Sửa đánh giá của bạn"
                  : "Viết đánh giá"}
            </span>
          </button>
        </div>
      </div>

      {notice ? (
        <p className="booking-notice" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="booking-error" role="alert">
          {error}
        </p>
      ) : null}

      {/* Collapsible Review Form (hidden by default to prioritize social proof) */}
      {formOpen ? (
        <form className="review-form" onSubmit={handleSubmitReview}>
          <div className="booking-row-top">
            <h3 ref={formHeadingRef} tabIndex={-1}>
              {data?.myReview ? "Cập nhật đánh giá của bạn" : "Viết đánh giá trải nghiệm"}
            </h3>
            {data?.myReview?.status === "HIDDEN" ? (
              <span className="booking-status status-cancelled">
                Đánh giá của bạn đang tạm ẩn bởi Quản trị viên
              </span>
            ) : null}
          </div>

          <fieldset className="review-rating-fieldset" disabled={busy}>
            <legend>Chọn mức điểm đánh giá *</legend>
            <div className="review-rating-pills">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  className={`review-star-btn ${rating === star ? "is-selected" : ""}`}
                  aria-pressed={rating === star}
                  onClick={() => setRating(star)}
                >
                  <strong>{star} sao</strong>
                  <span>{ratingLabels[star]}</span>
                </button>
              ))}
            </div>
          </fieldset>

          {user && data?.eligibleBookings && data.eligibleBookings.length > 0 ? (
            <label className="review-field">
              Liên kết đơn đặt dịch vụ của bạn tại địa điểm này (Xác thực trải nghiệm)
              <select
                value={bookingId}
                onChange={(e) => setBookingId(e.target.value)}
                disabled={busy}
              >
                <option value="">Tự động đối chiếu đơn đặt hợp lệ</option>
                {data.eligibleBookings.map((b) => (
                  <option key={b.id} value={b.id}>
                    Mã đơn {b.booking_code} ({b.status === "COMPLETED" ? "Hoàn tất" : "Đã xác nhận"})
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <label className="review-field">
            <span className="review-field-label-row">
              <span>Nhận xét chi tiết *</span>
              <span className="review-char-count">{comment.length} / 2000</span>
            </span>
            <textarea
              rows={3}
              required
              minLength={5}
              maxLength={2000}
              disabled={busy}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Chia sẻ trải nghiệm thực tế của bạn về không gian, chất lượng phục vụ, vị trí di chuyển…"
            />
          </label>

          <div className="booking-actions">
            <button type="submit" className="button primary" disabled={busy}>
              <Icon name="chat" size={18} />
              <span>
                {busy
                  ? "Đang gửi…"
                  : data?.myReview
                    ? "Lưu cập nhật đánh giá"
                    : "Gửi đánh giá"}
              </span>
            </button>
            <button
              type="button"
              className="button secondary"
              disabled={busy}
              onClick={() => setFormOpen(false)}
            >
              Hủy
            </button>
            {user && data?.myReview ? (
              <button
                type="button"
                className="button secondary trip-danger-btn"
                disabled={busy}
                onClick={handleDeleteMyReview}
              >
                <Icon name="delete" size={16} /> Xóa đánh giá của tôi
              </button>
            ) : null}
          </div>
        </form>
      ) : null}

      {loading ? (
        <CatLoader size={64} label="Đang tải đánh giá dịch vụ…" />
      ) : (
        <>
          {/* Rating Summary Grid */}
          <div className="review-summary-grid">
            <div className="review-score-box">
              <span className="review-score-label">Điểm đánh giá TripMate</span>
              <div className="review-score-headline">
                <strong className="review-score-number">
                  {summary?.averageRating != null ? summary.averageRating.toFixed(1) : "—"}
                </strong>
                {summary?.averageRating != null ? (
                  <span className="review-score-scale">/ 5</span>
                ) : null}
              </div>
              {summary?.averageRating != null ? (
                <div className="review-stars-visual" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Icon
                      key={s}
                      name="star"
                      size={16}
                      className={
                        s <= Math.round(summary.averageRating ?? 0)
                          ? "review-star-filled"
                          : "review-star-empty"
                      }
                    />
                  ))}
                </div>
              ) : null}
              <span className="booking-meta">
                {totalReviews > 0
                  ? `${totalReviews} nhận xét từ người dùng`
                  : "Chưa có nhận xét nào — hãy là người đầu tiên"}
              </span>
            </div>

            <div className="review-bars" aria-label="Phân bố mức điểm đánh giá">
              {([5, 4, 3, 2, 1] as const).map((star) => {
                const count = summary?.distribution[String(star) as "1" | "2" | "3" | "4" | "5"] ?? 0;
                const pct = totalReviews > 0 ? Math.round((count / totalReviews) * 100) : 0;
                const active = starFilter === star;
                return (
                  <button
                    key={star}
                    type="button"
                    className={`review-bar-row review-bar-btn ${active ? "is-active" : ""}`}
                    aria-pressed={active}
                    onClick={() => setStarFilter((prev) => (prev === star ? "ALL" : star))}
                    title={`Lọc nhận xét ${star} sao`}
                  >
                    <span className="review-bar-label">{star} sao</span>
                    <div className="review-bar-track" aria-hidden="true">
                      <div className="review-bar-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="review-bar-count">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Community Reviews List directly beneath Summary */}
          <div className="review-list-wrap">
            <div className="review-list-header">
              <h3>Nhận xét từ du khách ({data?.reviews.length ?? 0})</h3>
              {totalReviews > 0 ? (
                <div className="review-filter-bar" role="group" aria-label="Lọc đánh giá">
                  <button
                    type="button"
                    className={`review-filter-pill ${starFilter === "ALL" && aspectFilter === "ALL" && !verifiedOnly ? "is-active" : ""
                      }`}
                    aria-pressed={
                      starFilter === "ALL" && aspectFilter === "ALL" && !verifiedOnly
                    }
                    onClick={resetFilters}
                  >
                    Tất cả ({totalReviews})
                  </button>

                  {(Object.keys(aspectMatchers) as Exclude<AspectFilter, "ALL">[]).map((key) => {
                    const count = aspectCounts[key];
                    if (count === 0) return null;
                    return (
                      <button
                        key={key}
                        type="button"
                        className={`review-filter-pill ${aspectFilter === key ? "is-active" : ""}`}
                        aria-pressed={aspectFilter === key}
                        onClick={() => setAspectFilter((prev) => (prev === key ? "ALL" : key))}
                      >
                        {aspectMatchers[key].label} ({count})
                      </button>
                    );
                  })}

                  {verifiedCount > 0 ? (
                    <button
                      type="button"
                      className={`review-filter-pill ${verifiedOnly ? "is-active" : ""}`}
                      aria-pressed={verifiedOnly}
                      onClick={() => setVerifiedOnly((v) => !v)}
                    >
                      <Icon name="verified" size={16} /> Đã đặt qua TripMate ({verifiedCount})
                    </button>
                  ) : null}

                  {[5, 4, 3, 2, 1].map((s) => {
                    const cnt = summary?.distribution[String(s) as "1" | "2" | "3" | "4" | "5"] ?? 0;
                    if (cnt === 0) return null;
                    return (
                      <button
                        key={s}
                        type="button"
                        className={`review-filter-pill ${starFilter === s ? "is-active" : ""}`}
                        aria-pressed={starFilter === s}
                        onClick={() => setStarFilter((prev) => (prev === s ? "ALL" : s))}
                      >
                        {s} sao ({cnt})
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {!data?.reviews.length ? (
              <p className="booking-meta">
                Chưa có nhận xét nào cho dịch vụ này. Nhấn &ldquo;Viết đánh giá&rdquo; ở góc phải để chia sẻ trải nghiệm đầu tiên.
              </p>
            ) : filteredReviews.length === 0 ? (
              <div className="review-empty-filter">
                <p className="booking-meta">Không có nhận xét nào khớp bộ lọc đã chọn.</p>
                <button
                  type="button"
                  className="button secondary"
                  onClick={resetFilters}
                >
                  Xem tất cả nhận xét
                </button>
              </div>
            ) : (
              <ul className="review-list">
                {filteredReviews.map((rev) => (
                  <li key={rev.id} className="review-item">
                    <div className="review-item-head">
                      <div className="review-author-wrap">
                        <span
                          className="review-author-avatar"
                          style={avatarStyle(rev.userName)}
                          aria-hidden="true"
                        >
                          {initialOf(rev.userName)}
                        </span>
                        <div>
                          <strong>{rev.userName}</strong>
                          <span className="booking-meta review-author-date">
                            {formatTripDate(rev.createdAt)}
                          </span>
                        </div>
                      </div>
                      <div className="review-badges">
                        <span className="review-score-pill">
                          <Icon name="star" size={16} className="review-pill-star" />
                          {rev.rating} / 5 · {ratingLabels[rev.rating] ?? "Tốt"}
                        </span>
                        {rev.verifiedBooking ? (
                          <span className="review-verified-pill">
                            <Icon name="verified" size={16} /> Đã đặt qua TripMate
                            {rev.bookingCode ? ` (${rev.bookingCode})` : ""}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <p className="review-comment">{rev.comment}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
