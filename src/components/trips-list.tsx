"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, apiPage, messageOf, RequestError, todayVN } from "@/lib/client-api";
import {
  cleanTripDescription,
  formatTripDate,
  formatTripMoney,
  tripRoles,
  tripStatuses,
  type TripListItem,
  type TripStatus,
} from "@/lib/trip-display";
import { AuthEntry } from "./auth-entry";
import { useSession } from "./session-provider";
import { Icon } from "./ui/icon";

type Loaded = {
  key: string;
  rows?: TripListItem[];
  totalPages?: number;
  total?: number;
  error?: Error;
};

type DestinationOption = { id: number; name: string };

export function TripsList() {
  const router = useRouter();
  const { user, setUser } = useSession();
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ key: "" });
  const [destinations, setDestinations] = useState<DestinationOption[]>([]);
  const [authOpen, setAuthOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [formError, setFormError] = useState("");

  const [title, setTitle] = useState("");
  const [destinationId, setDestinationId] = useState("");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [estimatedBudget, setEstimatedBudget] = useState("0");
  const [status, setStatus] = useState<TripStatus>("DRAFT");
  const [description, setDescription] = useState("");

  const authDialog = useRef<HTMLDialogElement>(null);
  const createDialog = useRef<HTMLDialogElement>(null);
  const loginTrigger = useRef<HTMLButtonElement>(null);
  const createTrigger = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);

  const key = `trips:${page}:${retry}:${user?.id ?? "anonymous"}`;
  const loading = loaded.key !== key;
  const error = loading ? undefined : loaded.error;
  const needsLogin = error instanceof RequestError && error.status === 401;

  useEffect(() => {
    const controller = new AbortController();
    apiPage<TripListItem>(`/api/trips?limit=10&page=${page}`, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) {
          setLoaded({
            key,
            rows: value.data,
            totalPages: value.pagination.totalPages,
            total: value.pagination.total,
          });
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ key, error: cause instanceof Error ? cause : new Error(messageOf(cause)) });
        if (cause instanceof RequestError && cause.status === 401 && user) setUser(null);
      });
    return () => controller.abort();
  }, [page, key, setUser, user]);

  async function openCreateDialog() {
    setFormError("");
    setMutationError("");
    if (!startDate) {
      const today = todayVN();
      setStartDate(today);
      setEndDate(today);
    }
    setCreateOpen(true);
    createDialog.current?.showModal();
    if (!destinations.length) {
      try {
        const list = await api<DestinationOption[]>("/api/trips/suggestions");
        setDestinations(list);
      } catch {
        // Optional destination dropdown; form still works without it.
      }
    }
  }

  async function handleCreateTrip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    if (!title.trim()) {
      setFormError("Vui lòng nhập tên chuyến đi.");
      return;
    }
    if (!startDate || !endDate || endDate < startDate) {
      setFormError("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
      return;
    }
    const cleanBudget = estimatedBudget.trim() || "0";
    if (!/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/.test(cleanBudget)) {
      setFormError("Ngân sách dự kiến phải là số không âm hợp lệ.");
      return;
    }

    pending.current = true;
    setBusy(true);
    setFormError("");
    try {
      const created = await api<{ id: number }>("/api/trips", {
        method: "POST",
        body: JSON.stringify({
          title: title.trim(),
          description: description.trim() || null,
          destinationId: destinationId ? Number(destinationId) : null,
          startDate,
          endDate,
          estimatedBudget: cleanBudget,
          currency: "VND",
          status,
        }),
      });
      createDialog.current?.close();
      router.push(`/trips/${created.id}`);
    } catch (cause) {
      setFormError(messageOf(cause));
      if (cause instanceof RequestError && cause.status === 401) setUser(null);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <main id="main-content" className="container booking-page" data-ui>
      <div className="booking-page-header">
        <div>
          <Link className="text-link" href="/">
            <Icon name="previous" /> Trang chủ TripMate
          </Link>
          <h1>Chuyến đi của tôi</h1>
          <p>Tạo, chỉnh sửa lịch trình, theo dõi ngân sách, liên kết booking và chia sẻ quyền cùng thành viên.</p>
        </div>
        <div className="booking-actions">
          {!loading && !needsLogin && !error && (
            <>
              <button
                ref={createTrigger}
                className="button primary"
                onClick={openCreateDialog}
                disabled={busy}
              >
                <Icon name="itinerary" /> Tạo chuyến đi
              </button>
              <button
                className="button secondary"
                onClick={() => {
                  setMutationError("");
                  setRetry((v) => v + 1);
                }}
                disabled={busy}
              >
                <Icon name="retry" /> Cập nhật
              </button>
            </>
          )}
        </div>
      </div>

      {mutationError && (
        <p className="booking-error" role="alert">
          {mutationError}
        </p>
      )}

      {loading ? (
        <section className="booking-card">
          <p role="status">Đang tải danh sách chuyến đi…</p>
        </section>
      ) : needsLogin ? (
        <section className="booking-card">
          <h2>Đăng nhập để quản lý chuyến đi</h2>
          <p>Đăng nhập để xem lịch trình đã lưu, tạo chuyến đi mới và cộng tác cùng thành viên.</p>
          <button
            ref={loginTrigger}
            className="button primary"
            onClick={() => {
              setAuthOpen(true);
              authDialog.current?.showModal();
            }}
          >
            Đăng nhập / Đăng ký
          </button>
        </section>
      ) : error ? (
        <section className="booking-card">
          <h2>Chưa tải được danh sách chuyến đi</h2>
          <p role="alert">{messageOf(error)}</p>
          <button className="button secondary" onClick={() => setRetry((v) => v + 1)}>
            Thử lại
          </button>
        </section>
      ) : (
        <>
          <p className="booking-meta">{loaded.total ?? 0} chuyến đi</p>
          {!loaded.rows?.length ? (
            <section className="booking-card">
              <h2>{page > 1 ? "Trang này chưa có chuyến đi" : "Bạn chưa có chuyến đi nào"}</h2>
              <p>Tạo chuyến đi thủ công hoặc dùng công cụ gợi ý lịch trình trên trang chủ.</p>
              <div className="booking-actions">
                <button className="button primary" onClick={openCreateDialog}>
                  <Icon name="itinerary" /> Tạo chuyến đi mới
                </button>
                <Link className="button secondary" href="/#planner">
                  Gợi ý lịch trình
                </Link>
              </div>
            </section>
          ) : (
            <div className="booking-list">
              {loaded.rows.map((row) => {
                const role = row.members[0]?.role;
                const cleanDesc = cleanTripDescription(row.description);
                return (
                  <article className="booking-card booking-row" key={row.id}>
                    <div className="booking-row-top">
                      <div>
                        <h2>
                          <Link href={`/trips/${row.id}`}>{row.title}</Link>
                        </h2>
                        <p className="booking-meta">
                          {row.destination ? `${row.destination.name} · ` : ""}
                          {formatTripDate(row.start_date)} – {formatTripDate(row.end_date)}
                        </p>
                      </div>
                      <div className="trip-badges">
                        {role && (
                          <span className="trip-role-badge">
                            {tripRoles[role] ?? role}
                          </span>
                        )}
                        <span className={`booking-status status-${row.status.toLowerCase()}`}>
                          {tripStatuses[row.status] ?? row.status}
                        </span>
                      </div>
                    </div>

                    {cleanDesc && <p className="trip-card-desc">{cleanDesc}</p>}

                    <div className="booking-row-top">
                      <div className="trip-card-stats">
                        <span>
                          <Icon name="budget" size={16} /> Dự kiến:{" "}
                          <strong>{formatTripMoney(row.estimated_budget, row.currency)}</strong>
                        </span>
                        <span>
                          <Icon name="date" size={16} /> {row._count.days} ngày
                        </span>
                        <span>
                          <Icon name="members" size={16} /> {row._count.members} thành viên
                        </span>
                        <span>
                          <Icon name="booking" size={16} /> {row._count.bookings} booking
                        </span>
                      </div>
                      <Link className="button secondary" href={`/trips/${row.id}`}>
                        Quản lý chuyến đi
                      </Link>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {(page > 1 || (loaded.totalPages ?? 0) > 1) && (
            <nav className="booking-actions" aria-label="Phân trang chuyến đi">
              <button
                className="button secondary"
                disabled={page === 1}
                onClick={() => setPage((p) => p - 1)}
              >
                Trước
              </button>
              <span>
                Trang {page} / {Math.max(1, loaded.totalPages ?? 1)}
              </span>
              <button
                className="button secondary"
                disabled={page >= (loaded.totalPages ?? 1)}
                onClick={() => setPage((p) => p + 1)}
              >
                Tiếp
              </button>
            </nav>
          )}
        </>
      )}

      <dialog
        ref={authDialog}
        className="tm-dialog auth-dialog"
        aria-label="Đăng nhập để quản lý chuyến đi"
        onClose={() => {
          setAuthOpen(false);
          loginTrigger.current?.focus();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) authDialog.current?.close();
        }}
      >
        {authOpen && <AuthEntry onClose={() => authDialog.current?.close()} />}
      </dialog>

      <dialog
        ref={createDialog}
        className="tm-dialog trip-dialog"
        aria-labelledby="create-trip-title"
        onClose={() => {
          setCreateOpen(false);
          createTrigger.current?.focus();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) createDialog.current?.close();
        }}
      >
        {createOpen && (
          <form className="trip-form" onSubmit={handleCreateTrip}>
            <div className="trip-dialog-head">
              <h2 id="create-trip-title">Tạo chuyến đi mới</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng"
                onClick={() => createDialog.current?.close()}
              >
                <Icon name="close" size={20} />
              </button>
            </div>
            {formError && (
              <p className="booking-error" role="alert">
                {formError}
              </p>
            )}
            <label>
              Tên chuyến đi *
              <input
                required
                maxLength={150}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Ví dụ: Khám phá Đà Nẵng 3 ngày"
              />
            </label>
            <div className="trip-form-grid">
              <label>
                Điểm đến
                <select
                  value={destinationId}
                  onChange={(e) => setDestinationId(e.target.value)}
                >
                  <option value="">Không chọn cụ thể</option>
                  {destinations.map((dest) => (
                    <option key={dest.id} value={dest.id}>
                      {dest.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Trạng thái
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TripStatus)}
                >
                  <option value="DRAFT">Bản nháp</option>
                  <option value="PLANNED">Đã lên kế hoạch</option>
                  <option value="COMPLETED">Hoàn tất</option>
                </select>
              </label>
              <label>
                Từ ngày *
                <input
                  type="date"
                  required
                  value={startDate}
                  onChange={(e) => {
                    setStartDate(e.target.value);
                    if (!endDate || e.target.value > endDate) {
                      setEndDate(e.target.value);
                    }
                  }}
                />
              </label>
              <label>
                Đến ngày *
                <input
                  type="date"
                  required
                  min={startDate || undefined}
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                />
              </label>
              <label>
                Ngân sách dự kiến (VND)
                <input
                  type="text"
                  inputMode="decimal"
                  value={estimatedBudget}
                  onChange={(e) => setEstimatedBudget(e.target.value)}
                  placeholder="0"
                />
              </label>
            </div>
            <label>
              Mô tả / Ghi chú
              <textarea
                rows={3}
                maxLength={5000}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Mục tiêu chuyến đi, lưu ý chung…"
              />
            </label>
            <div className="booking-actions">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => createDialog.current?.close()}
              >
                Hủy
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Đang tạo…" : "Tạo chuyến đi"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </main>
  );
}
