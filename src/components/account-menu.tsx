"use client";
import { useEffect, useRef, useState } from "react";
import { AuthEntry } from "./auth-entry";
import { useSession, type SessionUser } from "./session-provider";
import { api, messageOf, RequestError } from "@/lib/client-api";
import { Icon } from "@/components/ui/icon";
import Link from "next/link";
const statuses: Record<string, string> = {
  PENDING: "Chờ xử lý",
  CONFIRMED: "Đã xác nhận",
  CANCELLED: "Đã hủy",
  COMPLETED: "Hoàn tất",
  PAID: "Đã thanh toán",
  FAILED: "Thất bại",
  REFUNDED: "Đã hoàn tiền",
  DRAFT: "Bản nháp",
  PLANNED: "Đã lên kế hoạch",
};
type Row = {
  id: number;
  title?: string;
  booking_code?: string;
  status: string;
  total_amount?: string;
  start_date?: string;
  end_date?: string;
  payments?: { id: number; status: string }[];
};
type TripDetail = {
  title: string;
  days: {
    id: number;
    trip_date: string;
    items: { id: number; title: string; note: string | null }[];
  }[];
};
type FavoriteRow = {
  placeId: number;
  name: string;
  kind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  address: string | null;
  destinationName: string | null;
  favoritedAt: string;
  href: string;
};
const placeKindLabels: Record<string, string> = {
  HOTEL: "Khách sạn",
  RESTAURANT: "Nhà hàng",
  ATTRACTION: "Điểm tham quan",
};
function AccountPanel({ mode, onNavigate }: { mode: string; onNavigate: () => void }) {
  const { user, setUser } = useSession();
  const [rows, setRows] = useState<Row[]>([]),
    [favorites, setFavorites] = useState<FavoriteRow[]>([]),
    [profile, setProfile] = useState<SessionUser | null>(null),
    [detail, setDetail] = useState<TripDetail | null>(null);
  const [dashboard, setDashboard] = useState<{
    users: number;
    bookings: number;
  } | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState(""),
    [loading, setLoading] = useState(true),
    [busy, setBusy] = useState(false),
    [page, setPage] = useState(1),
    [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const path =
      mode === "account"
        ? "/api/users/me"
        : mode === "admin"
          ? "/api/admin/dashboard"
          : mode === "favorites"
            ? "/api/favorites"
            : `/api/${mode}?limit=10&page=${page}`;
    const options = { signal: controller.signal };
    const load =
      mode === "account"
        ? api<SessionUser>(path, options).then(setProfile)
        : mode === "admin"
          ? api<{ users: number; bookings: number }>(path, options).then(
            setDashboard,
          )
          : mode === "favorites"
            ? api<FavoriteRow[]>(path, options).then(setFavorites)
            : api<Row[]>(path, options).then(setRows);
    load
      .catch((e) => {
        if (!controller.signal.aborted) {
          setError(messageOf(e));
          if (e instanceof RequestError && e.status === 401) setUser(null);
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [mode, page, retry, setUser]);
  const reload = () => {
    setError("");
    setLoading(true);
    setRetry((n) => n + 1);
  };
  if (!user)
    return (
      <p role="status">
        Phiên đăng nhập đã hết hạn. Đóng cửa sổ và đăng nhập lại.
      </p>
    );
  return (
    <div className="account-panel">
      <h2>
        {
          {
            account: "Thông tin cá nhân",
            bookings: "Đơn đặt dịch vụ của tôi",
            trips: "Chuyến đi của tôi",
            favorites: "Địa điểm yêu thích",
            admin: "Quản trị hệ thống",
          }[mode]
        }
      </h2>
      {notice && <p role="status">{notice}</p>}
      {loading ? (
        <p role="status">Đang tải…</p>
      ) : error ? (
        <>
          <p role="alert">{error}</p>
          <button className="button secondary" onClick={reload}>
            Thử lại
          </button>
        </>
      ) : (
        <>
          {mode === "account" && profile && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (busy) return;
                setBusy(true);
                const data = new FormData(e.currentTarget);
                try {
                  const updated = await api<SessionUser>("/api/users/me", {
                    method: "PATCH",
                    body: JSON.stringify({
                      fullName: data.get("fullName"),
                      phone: data.get("phone") || null,
                    }),
                  });
                  setProfile(updated);
                  setUser(updated);
                  setError("");
                  setNotice("Đã cập nhật thông tin cá nhân.");
                } catch (e) {
                  setError(messageOf(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              <p>{profile.email}</p>
              <label>
                Họ tên
                <input
                  name="fullName"
                  autoComplete="name"
                  required
                  maxLength={120}
                  defaultValue={profile.full_name}
                />
              </label>
              <label>
                Số điện thoại
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  pattern="[+]?[0-9 \(\)\-]{6,30}"
                  defaultValue={profile.phone ?? ""}
                />
              </label>
              <button className="button primary" disabled={busy}>
                {busy ? "Đang lưu…" : "Lưu thông tin"}
              </button>
            </form>
          )}
          {dashboard && (
            <div>
              <p>
                {dashboard.users} tài khoản · {dashboard.bookings} đơn đặt dịch vụ.
              </p>
              <p>
                <Link className="button primary" href="/admin" onClick={onNavigate}>
                  Mở trang quản trị vận hành
                </Link>
              </p>
            </div>
          )}
          {mode === "favorites" && (
            <>
              {!favorites.length ? (
                <p>
                  Bạn chưa lưu địa điểm yêu thích nào. Mở chi tiết khách sạn, nhà hàng hoặc điểm tham quan và nhấn &ldquo;Lưu yêu thích&rdquo; để lưu lại.
                </p>
              ) : (
                favorites.map((fav) => (
                  <article className="account-record" key={fav.placeId}>
                    <h3>{fav.name}</h3>
                    <p>
                      {placeKindLabels[fav.kind] ?? fav.kind}
                      {fav.destinationName ? ` · ${fav.destinationName}` : ""}
                    </p>
                    {fav.address && <p>{fav.address}</p>}
                    <div className="panel-actions">
                      <Link
                        className="button secondary"
                        href={fav.href}
                        onClick={onNavigate}
                      >
                        Xem chi tiết dịch vụ
                      </Link>
                      <button
                        type="button"
                        className="button secondary trip-danger-btn"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            await api("/api/favorites", {
                              method: "POST",
                              body: JSON.stringify({
                                placeId: fav.placeId,
                                favorite: false,
                              }),
                            });
                            setFavorites((prev) =>
                              prev.filter((item) => item.placeId !== fav.placeId),
                            );
                            setNotice(`Đã bỏ "${fav.name}" khỏi danh sách yêu thích.`);
                          } catch (e) {
                            setError(messageOf(e));
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Bỏ lưu
                      </button>
                    </div>
                  </article>
                ))
              )}
            </>
          )}
          {(mode === "bookings" || mode === "trips") && (
            <>
              {mode === "bookings" && <p><Link className="text-link" href="/bookings" onClick={onNavigate}>Mở trang quản lý đơn</Link></p>}
              {mode === "trips" && <p><Link className="text-link" href="/trips" onClick={onNavigate}>Mở trang quản lý chuyến đi</Link></p>}
              {!rows.length && (
                <p>
                  Bạn chưa có{" "}
                  {mode === "trips" ? "chuyến đi" : "đơn đặt dịch vụ"} trên
                  trang này.
                </p>
              )}
              {rows.map((row) => (
                <article className="account-record" key={row.id}>
                  <h3>{row.title ?? row.booking_code}</h3>
                  <p>Trạng thái: {statuses[row.status] ?? row.status}</p>
                  {row.start_date && (
                    <p>
                      {row.start_date.slice(0, 10)} —{" "}
                      {row.end_date?.slice(0, 10)}
                    </p>
                  )}
                  {row.total_amount != null && (
                    <p>
                      {Number(row.total_amount).toLocaleString("vi-VN")} VND
                    </p>
                  )}
                  {row.payments && (
                    <p>
                      Thanh toán:{" "}
                      {row.payments.length
                        ? row.payments
                          .map((p) =>
                            p.status === "PENDING"
                              ? "Chờ thanh toán"
                              : (statuses[p.status] ?? p.status),
                          )
                          .join(" · ")
                        : "Chưa có thanh toán"}
                    </p>
                  )}
                  {mode === "trips" && (
                    <div className="panel-actions">
                      <Link className="button secondary" href={`/trips/${row.id}`} onClick={onNavigate}>
                        Quản lý chuyến đi
                      </Link>
                      <button
                        className="button secondary"
                        disabled={busy}
                        onClick={async () => {
                          setBusy(true);
                          try {
                            setDetail(
                              await api<TripDetail>(`/api/trips/${row.id}`),
                            );
                          } catch (e) {
                            setError(messageOf(e));
                          } finally {
                            setBusy(false);
                          }
                        }}
                      >
                        Xem nhanh lịch trình
                      </button>
                    </div>
                  )}
                  {mode === "bookings" && <Link className="button secondary" href={`/bookings/${row.id}`} onClick={onNavigate}>Xem chi tiết đơn</Link>}
                </article>
              ))}
              <div className="panel-actions">
                <button
                  className="button secondary"
                  disabled={page === 1}
                  onClick={() => {
                    setLoading(true);
                    setPage((p) => p - 1);
                  }}
                >
                  Trước
                </button>
                <span>Trang {page}</span>
                <button
                  className="button secondary"
                  disabled={rows.length < 10}
                  onClick={() => {
                    setLoading(true);
                    setPage((p) => p + 1);
                  }}
                >
                  Tiếp
                </button>
              </div>
              {detail && (
                <section className="account-record">
                  <h3>{detail.title}</h3>
                  {detail.days.map((d) => (
                    <div key={d.id}>
                      <h4>{d.trip_date.slice(0, 10)}</h4>
                      {d.items.length ? (
                        d.items.map((i) => (
                          <p key={i.id}>
                            {i.title} — {i.note}
                          </p>
                        ))
                      ) : (
                        <p>Chưa có hoạt động.</p>
                      )}
                    </div>
                  ))}
                </section>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
export function AccountMenu() {
  const { user, setUser } = useSession();
  const [mode, setMode] = useState(""),
    [expanded, setExpanded] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null),
    root = useRef<HTMLDivElement>(null),
    trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!expanded) return;
    const outside = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setExpanded(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExpanded(false);
        trigger.current?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [expanded]);
  function open(next: string) {
    setExpanded(false);
    setMode(next);
    setError("");
    dialog.current?.showModal();
  }
  useEffect(() => {
    const handleOpenAuth = () => {
      setExpanded(false);
      setMode(user ? "account" : "login");
      setError("");
      dialog.current?.showModal();
    };
    window.addEventListener("tripmate:open-auth", handleOpenAuth);
    return () => window.removeEventListener("tripmate:open-auth", handleOpenAuth);
  }, [user]);
  return (
    <>
      <div
        className="account-navigation"
        ref={root}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setExpanded(false);
        }}
      >
        <button
          ref={trigger}
          className={user ? "account-trigger" : "account-login-button"}
          aria-label={user ? "Tài khoản" : "Đăng nhập / Đăng ký"}
          aria-expanded={expanded}
          aria-controls="account-dropdown"
          onClick={() => (user ? setExpanded((v) => !v) : open("login"))}
          onKeyDown={(e) => {
            if (user && e.key === "ArrowDown") {
              e.preventDefault();
              setExpanded(true);
              requestAnimationFrame(() =>
                root.current
                  ?.querySelector<HTMLButtonElement>(".account-dropdown button")
                  ?.focus(),
              );
            }
          }}
        >
          {user ? (
            <>
              <span className="account-avatar">
                <Icon name="account" size={22} aria-hidden="true" />
              </span>
              <Icon name="expand" size={18} aria-hidden="true" />
            </>
          ) : (
            "Đăng nhập / Đăng ký"
          )}
        </button>
        {expanded && user && (
          <nav
            id="account-dropdown"
            className="account-dropdown"
            aria-label="Tài khoản người dùng"
          >
            <div className="account-summary">
              <span className="account-avatar">
                <Icon name="account" size={22} />
              </span>
              <div>
                <strong>{user?.full_name ?? "Chào mừng đến TripMate"}</strong>
                <span>{user?.email ?? "Cùng bạn trên mỗi hành trình"}</span>
              </div>
            </div>
            {user ? (
              <>
                <button onClick={() => open("account")}>
                  Thông tin cá nhân
                </button>
                <button onClick={() => open("bookings")}>
                  Đơn đặt dịch vụ của tôi
                </button>
                <button onClick={() => open("trips")}>Chuyến đi của tôi</button>
                {user.role === "ADMIN" && (
                  <button onClick={() => open("admin")}>
                    Quản trị hệ thống
                  </button>
                )}
                <button onClick={() => open("favorites")}>
                  Địa điểm yêu thích
                </button>
                <button
                  disabled={busy}
                  onClick={async () => {
                    setBusy(true);
                    try {
                      await api("/api/auth/logout", { method: "POST" });
                      setUser(null);
                      setExpanded(false);
                    } catch (e) {
                      setError(messageOf(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {busy ? "Đang đăng xuất…" : "Đăng xuất"}
                </button>
              </>
            ) : (
              <>
                <button onClick={() => open("login")}>Đăng nhập</button>
                <button onClick={() => open("register")}>Đăng ký</button>
              </>
            )}
            {error && <p role="alert">{error}</p>}
          </nav>
        )}
      </div>
      <dialog
        ref={dialog}
        className={`tm-dialog ${["login", "register"].includes(mode) ? "auth-dialog" : ""}`}
        aria-label="Tài khoản TripMate"
        onClose={() => {
          setMode("");
          trigger.current?.focus();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) dialog.current?.close();
        }}
      >
        {["login", "register"].includes(mode) ? (
          <AuthEntry key={mode} onClose={() => dialog.current?.close()} />
        ) : (
          mode && (
            <>
              <button
                className="icon-button"
                aria-label="Đóng tài khoản"
                onClick={() => dialog.current?.close()}
              >
                <Icon name="close" size={20} />
              </button>
              <AccountPanel key={`${mode}:${user?.id}`} mode={mode} onNavigate={() => dialog.current?.close()} />
            </>
          )
        )}
      </dialog>
    </>
  );
}
