"use client";

import Link from "next/link";
import { useEffect, useState, type FormEvent } from "react";
import { api, clearApiCache, messageOf, peekApi } from "@/lib/client-api";
import { formatTripDate, placeKinds } from "@/lib/trip-display";
import { Icon } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";

type AdminReviewRow = {
  id: string;
  placeId: number;
  placeName: string;
  placeKind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  destinationName: string | null;
  userId: number;
  userName: string;
  userEmail: string;
  rating: number;
  comment: string;
  bookingId: number | null;
  bookingCode: string | null;
  verifiedBooking: boolean;
  status: "VISIBLE" | "HIDDEN";
  createdAt: string;
  updatedAt: string;
};

type AdminReviewsResponse = {
  stats: {
    totalReviews: number;
    visibleReviews: number;
    hiddenReviews: number;
    verifiedReviews: number;
    totalFavorites: number;
  };
  data: AdminReviewRow[];
};

function servicePath(kind: "HOTEL" | "RESTAURANT" | "ATTRACTION", id: number): string {
  const seg = kind === "HOTEL" ? "hotels" : kind === "RESTAURANT" ? "restaurants" : "attractions";
  return `/services/${seg}/${id}`;
}

export function AdminReviewsPanel() {
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [kindFilter, setKindFilter] = useState("ALL");
  const [searchInput, setSearchInput] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");

  const [payload, setPayload] = useState<AdminReviewsResponse | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const queryParams = new URLSearchParams();
  if (statusFilter !== "ALL") queryParams.set("status", statusFilter);
  if (kindFilter !== "ALL") queryParams.set("kind", kindFilter);
  if (appliedSearch) queryParams.set("search", appliedSearch);
  queryParams.set("limit", "50");
  const cachedPayload = peekApi<AdminReviewsResponse>(`/api/admin/reviews?${queryParams.toString()}`);

  const requestKey = `${statusFilter}:${kindFilter}:${appliedSearch}:${reloadKey}`;
  const loading = useMinLoading(loadedKey !== requestKey && !cachedPayload);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (statusFilter !== "ALL") params.set("status", statusFilter);
    if (kindFilter !== "ALL") params.set("kind", kindFilter);
    if (appliedSearch) params.set("search", appliedSearch);

    api<AdminReviewsResponse>(`/api/admin/reviews?${params.toString()}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) {
          setPayload(res);
          setError("");
          setLoadedKey(requestKey);
        }
      })
      .catch((cause) => {
        if (!controller.signal.aborted) {
          setError(messageOf(cause));
          setLoadedKey(requestKey);
        }
      });

    return () => controller.abort();
  }, [statusFilter, kindFilter, appliedSearch, reloadKey, requestKey]);

  function handleFilterSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAppliedSearch(searchInput.trim());
  }

  async function handleToggleStatus(row: AdminReviewRow) {
    if (busyId) return;
    const nextStatus = row.status === "VISIBLE" ? "HIDDEN" : "VISIBLE";
    setBusyId(row.id);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/reviews/${row.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      });
      setNotice(
        nextStatus === "HIDDEN"
          ? `Đã ẩn đánh giá của "${row.userName}" tại ${row.placeName}.`
          : `Đã hiển thị lại đánh giá của "${row.userName}" tại ${row.placeName}.`,
      );
      setReloadKey((k) => k + 1);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusyId("");
    }
  }

  async function handleDeleteReview(row: AdminReviewRow) {
    if (busyId) return;
    setBusyId(row.id);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/reviews/${row.id}`, {
        method: "DELETE",
      });
      setNotice(`Đã xóa vĩnh viễn đánh giá của "${row.userName}".`);
      setReloadKey((k) => k + 1);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusyId("");
    }
  }

  const currentPayload = payload ?? cachedPayload ?? null;
  const stats = currentPayload?.stats;
  const rows = currentPayload?.data ?? [];

  return (
    <section className="admin-section" aria-label="Quản lý đánh giá và yêu thích">
      {stats && (
        <div className="admin-kpi-strip">
          <div className="admin-kpi-cell">
            <span className="admin-kpi-label">Tổng đánh giá</span>
            <strong className="admin-kpi-value">{stats.totalReviews}</strong>
          </div>
          <div className="admin-kpi-cell">
            <span className="admin-kpi-label">Đang hiển thị / Đã ẩn</span>
            <strong className="admin-kpi-value">
              {stats.visibleReviews} / {stats.hiddenReviews}
            </strong>
          </div>
          <div className="admin-kpi-cell">
            <span className="admin-kpi-label">Xác thực từ Booking</span>
            <strong className="admin-kpi-value">{stats.verifiedReviews}</strong>
          </div>
          <div className="admin-kpi-cell">
            <span className="admin-kpi-label">Lượt lưu Yêu thích</span>
            <strong className="admin-kpi-value">{stats.totalFavorites}</strong>
          </div>
        </div>
      )}

      <div className="booking-card">
        <form className="admin-toolbar" onSubmit={handleFilterSubmit}>
          <label className="admin-search-field">
            Tìm kiếm đánh giá
            <input
              type="search"
              placeholder="Tên địa điểm, người dùng, mã đơn, nội dung…"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </label>
          <label>
            Loại dịch vụ
            <select value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
              <option value="ALL">Tất cả loại</option>
              <option value="HOTEL">Khách sạn</option>
              <option value="RESTAURANT">Nhà hàng</option>
              <option value="ATTRACTION">Điểm tham quan</option>
            </select>
          </label>
          <label>
            Trạng thái hiển thị
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">Tất cả trạng thái</option>
              <option value="VISIBLE">Đang hiển thị</option>
              <option value="HIDDEN">Đang ẩn</option>
            </select>
          </label>
          <button type="submit" className="button secondary">
            <Icon name="search" size={16} /> Lọc
          </button>
          <button
            type="button"
            className="button secondary"
            onClick={() => {
              clearApiCache();
              setPayload(null);
              setSearchInput("");
              setAppliedSearch("");
              setKindFilter("ALL");
              setStatusFilter("ALL");
              setReloadKey((k) => k + 1);
            }}
          >
            <Icon name="retry" size={16} /> Làm mới
          </button>
        </form>

        {notice && (
          <p className="booking-notice" role="status">
            {notice}
          </p>
        )}
        {error && (
          <p className="booking-error" role="alert">
            {error}
          </p>
        )}

        {loading ? (
          <CatLoader label="Đang tải danh sách đánh giá…" />
        ) : !rows.length ? (
          <p className="admin-empty-inline">
            Không có đánh giá nào khớp với bộ lọc hiện tại.
          </p>
        ) : (
          <div className="admin-table-wrap" style={{ marginTop: "16px" }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Dịch vụ / Địa điểm</th>
                  <th>Người đánh giá</th>
                  <th>Điểm</th>
                  <th>Nội dung nhận xét</th>
                  <th>Trạng thái</th>
                  <th>Thao tác</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link
                        className="text-link"
                        href={servicePath(row.placeKind, row.placeId)}
                      >
                        {row.placeName}
                      </Link>
                      <div className="booking-meta">
                        {placeKinds[row.placeKind] ?? row.placeKind}
                        {row.destinationName ? ` · ${row.destinationName}` : ""}
                      </div>
                    </td>
                    <td>
                      <strong>{row.userName}</strong>
                      <div className="booking-meta">{row.userEmail}</div>
                      <div className="booking-meta">{formatTripDate(row.createdAt)}</div>
                    </td>
                    <td>
                      <strong>{row.rating} / 5 sao</strong>
                      {row.verifiedBooking && (
                        <div className="booking-meta">
                          Đã đặt ({row.bookingCode ?? "Booking"})
                        </div>
                      )}
                    </td>
                    <td style={{ maxWidth: "340px" }}>
                      <p style={{ margin: 0, whiteSpace: "pre-line" }}>{row.comment}</p>
                    </td>
                    <td>
                      <span
                        className={`booking-status ${
                          row.status === "VISIBLE" ? "status-completed" : "status-cancelled"
                        }`}
                      >
                        {row.status === "VISIBLE" ? "Hiển thị" : "Đã ẩn"}
                      </span>
                    </td>
                    <td>
                      <div className="admin-row-actions">
                        <button
                          type="button"
                          className="button secondary"
                          disabled={busyId === row.id}
                          onClick={() => handleToggleStatus(row)}
                        >
                          {row.status === "VISIBLE" ? "Ẩn đánh giá" : "Hiển thị lại"}
                        </button>
                        <button
                          type="button"
                          className="button secondary trip-danger-btn"
                          disabled={busyId === row.id}
                          onClick={() => handleDeleteReview(row)}
                        >
                          <Icon name="delete" size={16} /> Xóa
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
