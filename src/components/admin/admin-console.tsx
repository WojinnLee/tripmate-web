"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, clearApiCache, messageOf, peekApi } from "@/lib/client-api";
import { bookingMoney, bookingStatuses, paymentStatuses } from "@/lib/booking-display";
import { Icon, type IconName } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";
import { AdminPlacesPanel, type AdminPlaceRow } from "./admin-places";
import { AdminHotelResources, AdminRestaurantResources, AdminAttractionResources } from "./admin-resources";
import { AdminBookingsPanel, AdminUsersPanel } from "./admin-bookings";
import { AdminReviewsPanel } from "./admin-reviews";

type Tab = "dashboard" | "places" | "hotels" | "restaurants" | "attractions" | "bookings" | "reviews" | "users";

type DashboardData = {
  users: number;
  bookings: number;
  bookingStatuses: { status: string; _count: number; _sum: { total_amount: string | null } }[];
  payments: { status: string; currency: string; _count: number; _sum: { amount: string | null } }[];
};

type NavGroup = {
  label: string;
  items: { id: Tab; label: string; icon: IconName }[];
};

const navGroups: NavGroup[] = [
  {
    label: "Vận hành",
    items: [
      { id: "dashboard", label: "Tổng quan", icon: "settings" },
      { id: "bookings", label: "Booking & Thanh toán", icon: "budget" },
      { id: "places", label: "Địa điểm", icon: "place" },
    ],
  },
  {
    label: "Cấu hình dịch vụ",
    items: [
      { id: "hotels", label: "Khách sạn · Phòng & Giá", icon: "hotel" },
      { id: "restaurants", label: "Nhà hàng · Bàn & Lịch", icon: "restaurant" },
      { id: "attractions", label: "Điểm tham quan · Vé", icon: "booking" },
    ],
  },
  {
    label: "Hệ thống",
    items: [
      { id: "reviews", label: "Đánh giá & Yêu thích", icon: "chat" },
      { id: "users", label: "Tài khoản", icon: "members" },
    ],
  },
];

const tabMeta: Record<Tab, { title: string; subtitle: string }> = {
  dashboard: { title: "Tổng quan vận hành", subtitle: "Theo dõi đơn đặt dịch vụ, trạng thái thu tiền và truy cập nhanh các phân hệ." },
  places: { title: "Quản lý địa điểm", subtitle: "Thêm, chỉnh sửa thông tin khách sạn, nhà hàng và điểm tham quan." },
  hotels: { title: "Khách sạn · Phòng & Giá", subtitle: "Cấu hình loại phòng, giá từng đêm và tồn phòng theo ngày." },
  restaurants: { title: "Nhà hàng · Bàn & Lịch", subtitle: "Quản lý danh sách bàn, sức chứa và lịch phục vụ theo thứ." },
  attractions: { title: "Điểm tham quan · Vé", subtitle: "Cấu hình loại vé, giá bán và tồn vé theo ngày." },
  bookings: { title: "Booking & Thanh toán", subtitle: "Xử lý xác nhận, hủy, hoàn tất đơn và ghi nhận thanh toán thủ công." },
  reviews: { title: "Đánh giá & Yêu thích", subtitle: "Kiểm duyệt nhận xét của du khách, ẩn nội dung không phù hợp và theo dõi lượt lưu yêu thích." },
  users: { title: "Quản lý tài khoản", subtitle: "Theo dõi người dùng và bật/tắt trạng thái hoạt động." },
};

export function AdminConsole() {
  const [tab, setTab] = useState<Tab>("dashboard");
  const [hotelId, setHotelId] = useState<number | null>(null);
  const [restaurantId, setRestaurantId] = useState<number | null>(null);
  const [attractionId, setAttractionId] = useState<number | null>(null);

  const [dashboard, setDashboard] = useState<DashboardData | null>(
    () => peekApi<DashboardData>("/api/admin/dashboard") ?? null,
  );
  const [dashLoading, setDashLoading] = useState(
    () => peekApi<DashboardData>("/api/admin/dashboard") === undefined,
  );
  const showDashLoading = useMinLoading(dashLoading);
  const [dashError, setDashError] = useState("");
  const [dashReload, setDashReload] = useState(0);

  useEffect(() => {
    if (tab !== "dashboard") return;
    const controller = new AbortController();
    api<DashboardData>("/api/admin/dashboard", { signal: controller.signal })
      .then((d) => {
        if (!controller.signal.aborted) {
          setDashboard(d);
          setDashError("");
        }
      })
      .catch((e) => {
        if (!controller.signal.aborted) setDashError(messageOf(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDashLoading(false);
      });
    return () => controller.abort();
  }, [tab, dashReload]);

  function handleManageService(place: AdminPlaceRow) {
    if (place.kind === "HOTEL") {
      setHotelId(place.id);
      setTab("hotels");
    } else if (place.kind === "RESTAURANT") {
      setRestaurantId(place.id);
      setTab("restaurants");
    } else {
      setAttractionId(place.id);
      setTab("attractions");
    }
  }

  const pendingCount = dashboard?.bookingStatuses.find((s) => s.status === "PENDING")?._count ?? 0;
  const paidVnd = dashboard?.payments.find((p) => p.status === "PAID" && p.currency === "VND")?._sum.amount ?? "0";
  const maxStatusCount = Math.max(1, ...(dashboard?.bookingStatuses.map((s) => s._count) ?? [1]));

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar scrollbar-clean" aria-label="Điều hướng quản trị">
        <div className="admin-sidebar-head">
          <span className="admin-workspace-badge">TripMate Ops</span>
          <Link className="admin-back-link" href="/">
            <Icon name="previous" size={16} />
            <span>Trang chủ</span>
          </Link>
        </div>

        <nav className="admin-nav">
          {navGroups.map((group) => (
            <div key={group.label} className="admin-nav-group">
              <div className="admin-nav-label">{group.label}</div>
              <div className="admin-nav-items">
                {group.items.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={`admin-nav-item ${active ? "is-active" : ""}`}
                      aria-current={active ? "page" : undefined}
                      onClick={() => setTab(item.id)}
                    >
                      <Icon name={item.icon} size={18} />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>
      </aside>

      <main id="main-content" className="admin-main scrollbar-clean">
        <header className="admin-topbar">
          <div>
            <h1>{tabMeta[tab].title}</h1>
            <p className="admin-subtitle">{tabMeta[tab].subtitle}</p>
          </div>
          {tab === "dashboard" && (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                clearApiCache();
                setDashLoading(true);
                setDashReload((n) => n + 1);
              }}
            >
              <Icon name="retry" size={16} /> Làm mới
            </button>
          )}
        </header>

        {tab === "dashboard" && (
          <section className="admin-section" aria-labelledby="admin-dash-heading">
            <h2 id="admin-dash-heading" className="sr-only">Số liệu tổng quan</h2>
            {showDashLoading ? (
              <div className="admin-card">
                <CatLoader label="Đang tải số liệu tổng quan…" />
              </div>
            ) : dashError ? (
              <div className="admin-card">
                <p className="booking-error" role="alert">{dashError}</p>
              </div>
            ) : dashboard && (
              <>
                <div className="admin-kpi-strip">
                  <div className="admin-kpi-cell">
                    <span className="admin-kpi-label">Tổng tài khoản</span>
                    <strong className="admin-kpi-value">{dashboard.users}</strong>
                  </div>
                  <div className="admin-kpi-cell">
                    <span className="admin-kpi-label">Tổng đơn đặt</span>
                    <strong className="admin-kpi-value">{dashboard.bookings}</strong>
                  </div>
                  <div className="admin-kpi-cell">
                    <span className="admin-kpi-label">Đơn chờ xử lý</span>
                    <strong className="admin-kpi-value">{pendingCount}</strong>
                  </div>
                  <div className="admin-kpi-cell">
                    <span className="admin-kpi-label">Đã xác nhận thu (VND)</span>
                    <strong className="admin-kpi-value">{bookingMoney(paidVnd)}</strong>
                  </div>
                </div>

                <div className="admin-dash-grid">
                  <article className="admin-card">
                    <div className="admin-card-head">
                      <h3>Phân bố đơn theo trạng thái</h3>
                      <button type="button" className="admin-link-btn" onClick={() => setTab("bookings")}>
                        Xử lý đơn <Icon name="forward" size={16} />
                      </button>
                    </div>
                    {!dashboard.bookingStatuses.length ? (
                      <p className="admin-empty-inline">Chưa có đơn đặt dịch vụ nào.</p>
                    ) : (
                      <div className="admin-progress-list">
                        {dashboard.bookingStatuses.map((s) => {
                          const pct = Math.round((s._count / maxStatusCount) * 100);
                          return (
                            <div key={s.status} className="admin-progress-row">
                              <div className="admin-progress-top">
                                <span className="admin-progress-name">{bookingStatuses[s.status] ?? s.status}</span>
                                <span className="admin-progress-meta">
                                  <strong>{s._count} đơn</strong> · {s._sum.total_amount ? bookingMoney(s._sum.total_amount) : "0 VND"}
                                </span>
                              </div>
                              <div className="admin-progress-track" aria-hidden="true">
                                <div className="admin-progress-fill" style={{ width: `${pct}%` }} />
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </article>

                  <div className="admin-dash-side">
                    <article className="admin-card">
                      <div className="admin-card-head">
                        <h3>Trạng thái thanh toán</h3>
                      </div>
                      {!dashboard.payments.length ? (
                        <p className="admin-empty-inline">Chưa có giao dịch thanh toán.</p>
                      ) : (
                        <div className="admin-table-wrap">
                          <table className="admin-table">
                            <thead>
                              <tr>
                                <th>Trạng thái</th>
                                <th className="is-num">Số GD</th>
                                <th className="is-num">Tổng tiền</th>
                              </tr>
                            </thead>
                            <tbody>
                              {dashboard.payments.map((p) => (
                                <tr key={`${p.status}:${p.currency}`}>
                                  <td>{paymentStatuses[p.status] ?? p.status}</td>
                                  <td className="is-num">{p._count}</td>
                                  <td className="is-num">{p._sum.amount ? bookingMoney(p._sum.amount, p.currency) : `0 ${p.currency}`}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                      <p className="admin-note">
                        Giao dịch PENDING chưa tính vào khoản đã thu; số liệu cổng nội bộ là dữ liệu phát triển.
                      </p>
                    </article>

                    <article className="admin-card">
                      <div className="admin-card-head">
                        <h3>Thao tác nhanh</h3>
                      </div>
                      <div className="admin-quick-list">
                        <button type="button" className="admin-quick-item" onClick={() => setTab("places")}>
                          <Icon name="place" size={18} />
                          <span>Quản lý địa điểm</span>
                          <Icon name="next" size={16} />
                        </button>
                        <button type="button" className="admin-quick-item" onClick={() => setTab("hotels")}>
                          <Icon name="hotel" size={18} />
                          <span>Cập nhật phòng &amp; giá</span>
                          <Icon name="next" size={16} />
                        </button>
                        <button type="button" className="admin-quick-item" onClick={() => setTab("restaurants")}>
                          <Icon name="restaurant" size={18} />
                          <span>Cấu hình bàn &amp; lịch</span>
                          <Icon name="next" size={16} />
                        </button>
                        <button type="button" className="admin-quick-item" onClick={() => setTab("attractions")}>
                          <Icon name="booking" size={18} />
                          <span>Quản lý loại vé &amp; tồn</span>
                          <Icon name="next" size={16} />
                        </button>
                      </div>
                    </article>
                  </div>
                </div>
              </>
            )}
          </section>
        )}

        {tab === "places" && <AdminPlacesPanel onManageService={handleManageService} />}
        {tab === "hotels" && <AdminHotelResources selectedPlaceId={hotelId} onSelectPlace={setHotelId} />}
        {tab === "restaurants" && <AdminRestaurantResources selectedPlaceId={restaurantId} onSelectPlace={setRestaurantId} />}
        {tab === "attractions" && <AdminAttractionResources selectedPlaceId={attractionId} onSelectPlace={setAttractionId} />}
        {tab === "bookings" && <AdminBookingsPanel />}
        {tab === "reviews" && <AdminReviewsPanel />}
        {tab === "users" && <AdminUsersPanel />}
      </main>
    </div>
  );
}
