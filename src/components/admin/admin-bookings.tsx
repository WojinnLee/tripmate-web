"use client";

import { useEffect, useState } from "react";
import { api, apiPage, messageOf, peekApi, peekApiPage } from "@/lib/client-api";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";
import {
  type Booking,
  bookingDateTime,
  bookingItemQuantity,
  bookingItemWhen,
  bookingMoney,
  bookingStatuses,
  paymentStatuses,
} from "@/lib/booking-display";

type AdminBookingRow = Booking & {
  payments: { id: number; status: string; amount: string; currency: string; payment_method?: string; transaction_reference?: string | null }[];
};

type AdminUserRow = {
  id: number;
  email: string;
  full_name: string;
  phone: string | null;
  role: "USER" | "ADMIN";
  status: "ACTIVE" | "DISABLED";
  created_at: string;
};

const statusClass: Record<string, string> = {
  PENDING: "status-pending",
  CONFIRMED: "status-confirmed",
  CANCELLED: "status-cancelled",
  COMPLETED: "status-completed",
};

export function AdminBookingsPanel() {
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const bookingsUrl = `/api/admin/bookings?page=${page}&limit=10`;
  const cachedBookings = peekApiPage<AdminBookingRow>(bookingsUrl);
  const [rows, setRows] = useState<AdminBookingRow[]>(cachedBookings?.data ?? []);
  const [totalPages, setTotalPages] = useState(cachedBookings?.pagination.totalPages ?? 1);
  const [total, setTotal] = useState(cachedBookings?.pagination.total ?? 0);
  const [loading, setLoading] = useState(!cachedBookings);
  const showLoading = useMinLoading(loading && !cachedBookings);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [detail, setDetail] = useState<AdminBookingRow | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const cachedDetail =
    selectedId !== null ? peekApi<AdminBookingRow>(`/api/bookings/${selectedId}`) : undefined;
  const showDetailLoading = useMinLoading(
    selectedId !== null && (detailLoading || !detail) && !cachedDetail,
  );

  const [bookingStatusTarget, setBookingStatusTarget] = useState<"CONFIRMED" | "CANCELLED" | "COMPLETED">("CONFIRMED");
  const [bookingNote, setBookingNote] = useState("");
  const [paymentStatusTarget, setPaymentStatusTarget] = useState<"PAID" | "FAILED" | "REFUNDED">("PAID");
  const [paymentReference, setPaymentReference] = useState("");
  const [paymentNote, setPaymentNote] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    apiPage<AdminBookingRow>(`/api/admin/bookings?page=${page}&limit=10`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setRows(res.data);
        setTotalPages(Math.max(1, res.pagination.totalPages));
        setTotal(res.pagination.total);
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, reload]);

  useEffect(() => {
    if (!selectedId) return;
    const controller = new AbortController();
    api<AdminBookingRow>(`/api/bookings/${selectedId}`, { signal: controller.signal })
      .then((b) => {
        if (controller.signal.aborted) return;
        setDetail(b);
        if (b.status === "PENDING") setBookingStatusTarget("CONFIRMED");
        else if (b.status === "CONFIRMED") setBookingStatusTarget("COMPLETED");
        const pay = b.payments[0];
        if (pay?.status === "PENDING") setPaymentStatusTarget("PAID");
        else if (pay?.status === "PAID") setPaymentStatusTarget("REFUNDED");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailLoading(false);
      });
    return () => controller.abort();
  }, [selectedId, reload]);

  async function updateBookingStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/bookings/${detail.id}/status`, {
        method: "PATCH",
        body: JSON.stringify({ status: bookingStatusTarget, note: bookingNote.trim() }),
      });
      setNotice(`Đã cập nhật trạng thái đơn ${detail.booking_code} → ${bookingStatuses[bookingStatusTarget]}.`);
      setBookingNote("");
      setReload((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function updatePaymentStatus(e: React.FormEvent) {
    e.preventDefault();
    if (!detail || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/bookings/${detail.id}/payments/status`, {
        method: "PATCH",
        body: JSON.stringify({
          status: paymentStatusTarget,
          note: paymentNote.trim(),
          ...(paymentStatusTarget === "PAID" ? { reference: paymentReference.trim() } : {}),
        }),
      });
      setNotice(`Đã ghi nhận thanh toán ${paymentStatuses[paymentStatusTarget]} cho đơn ${detail.booking_code}.`);
      setPaymentNote("");
      setPaymentReference("");
      setReload((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const activePayment = detail?.payments[0] ?? null;

  return (
    <section className="admin-section" aria-label="Quản lý Booking và Thanh toán">
      <div className="admin-section-header">
        <p className="booking-meta">Tổng cộng {total} đơn đặt dịch vụ. Hủy đơn và hoàn tất tuân thủ hạn dịch vụ ở server.</p>
      </div>

      {notice && <p className="booking-notice" role="status">{notice}</p>}
      {error && <p className="booking-error" role="alert">{error}</p>}

      {showLoading ? (
        <CatLoader label="Đang tải danh sách booking…" />
      ) : !rows.length ? (
        <p>Chưa có đơn đặt dịch vụ nào.</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Mã đơn</th>
                <th>Khách hàng</th>
                <th>Dịch vụ</th>
                <th>Tổng tiền</th>
                <th>Trạng thái đơn</th>
                <th>Thanh toán</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((b) => {
                const pay = b.payments[0];
                return (
                  <tr key={b.id} className={b.id === selectedId ? "is-selected-row" : ""}>
                    <td>
                      <strong>{b.booking_code}</strong>
                      <div className="booking-meta">{bookingDateTime(b.created_at)}</div>
                    </td>
                    <td>
                      <div>{b.contact_name}</div>
                      <div className="booking-meta">{b.contact_email}</div>
                    </td>
                    <td>
                      {b.items.map((item) => (
                        <div key={item.id}>
                          {item.service_name} ({bookingItemQuantity(item)})
                        </div>
                      ))}
                    </td>
                    <td>{bookingMoney(b.total_amount, b.currency)}</td>
                    <td>
                      <span className={`booking-status ${statusClass[b.status] ?? ""}`}>
                        {bookingStatuses[b.status] ?? b.status}
                      </span>
                    </td>
                    <td>
                      {pay ? `${paymentStatuses[pay.status] ?? pay.status} (${pay.payment_method ?? "—"})` : /^0(?:\.0{1,2})?$/.test(b.total_amount) ? "Không trả trước" : "Chưa tạo"}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`button ${b.id === selectedId ? "primary" : "secondary"}`}
                        onClick={() => {
                          setError("");
                          setNotice("");
                          if (b.id === selectedId) {
                            setSelectedId(null);
                            setDetail(null);
                          } else {
                            setDetailLoading(true);
                            setSelectedId(b.id);
                          }
                        }}
                      >
                        {b.id === selectedId ? "Đang xem" : "Chi tiết / Xử lý"}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <nav className="pagination" aria-label="Phân trang booking">
          <button type="button" className="button secondary" disabled={page <= 1} onClick={() => { setLoading(true); setPage(page - 1); }}>
            Trang trước
          </button>
          <span>Trang {page} / {totalPages}</span>
          <button type="button" className="button secondary" disabled={page >= totalPages} onClick={() => { setLoading(true); setPage(page + 1); }}>
            Trang sau
          </button>
        </nav>
      )}

      {selectedId && (
        <div className="booking-card">
          {showDetailLoading || !detail ? (
            <CatLoader label={`Đang tải chi tiết đơn #${selectedId}…`} />
          ) : (
            <div className="admin-booking-detail">
              <div className="admin-section-header">
                <h3>Chi tiết đơn {detail.booking_code}</h3>
                <span className={`booking-status ${statusClass[detail.status] ?? ""}`}>
                  {bookingStatuses[detail.status] ?? detail.status}
                </span>
              </div>
              <p className="booking-meta">
                Liên hệ: {detail.contact_name} · {detail.contact_email} · {detail.contact_phone}
              </p>
              <ul className="admin-item-list">
                {detail.items.map((item) => (
                  <li key={item.id}>
                    <strong>{item.service_name}</strong> — {item.option_name ?? item.service_type} · {bookingItemWhen(item)} · {bookingItemQuantity(item)} · {bookingMoney(item.subtotal, detail.currency)}
                  </li>
                ))}
              </ul>
              <p><strong>Tổng đơn:</strong> {bookingMoney(detail.total_amount, detail.currency)}</p>

              <div className="admin-split-grid">
                <div>
                  <h4>Cập nhật trạng thái đơn</h4>
                  {["CANCELLED", "COMPLETED"].includes(detail.status) ? (
                    <p className="booking-meta">Đơn đã ở trạng thái kết thúc ({bookingStatuses[detail.status]}).</p>
                  ) : (
                    <form className="admin-inline-form" onSubmit={updateBookingStatus}>
                      <label>
                        Trạng thái mới
                        <select
                          value={bookingStatusTarget}
                          onChange={(e) => setBookingStatusTarget(e.target.value as "CONFIRMED" | "CANCELLED" | "COMPLETED")}
                        >
                          {detail.status === "PENDING" && <option value="CONFIRMED">Đã xác nhận (CONFIRMED)</option>}
                          {detail.status === "CONFIRMED" && <option value="COMPLETED">Hoàn tất (COMPLETED)</option>}
                          {detail.cancellation.canCancel && <option value="CANCELLED">Hủy đơn (CANCELLED)</option>}
                        </select>
                      </label>
                      <label>
                        Ghi chú xử lý *
                        <input required minLength={1} maxLength={500} value={bookingNote} placeholder="Ví dụ: Đã xác nhận với nhà cung cấp" onChange={(e) => setBookingNote(e.target.value)} />
                      </label>
                      <button type="submit" className="button primary" disabled={busy}>
                        {busy ? "Đang cập nhật…" : "Cập nhật trạng thái đơn"}
                      </button>
                    </form>
                  )}
                </div>

                <div>
                  <h4>Trạng thái thanh toán thủ công</h4>
                  {!activePayment ? (
                    <p className="booking-meta">
                      {/^0(?:\.0{1,2})?$/.test(detail.total_amount)
                        ? "Đơn 0 VND không yêu cầu thanh toán trước."
                        : "Chưa có yêu cầu thanh toán được tạo."}
                    </p>
                  ) : activePayment.payment_method === "INTERNAL" ? (
                    <p className="booking-meta">
                      Thanh toán trực tuyến ({paymentStatuses[activePayment.status] ?? activePayment.status}). Giao dịch trực tuyến chỉ cập nhật theo kết quả đã xác minh từ cổng/adapter thanh toán, không ghi nhận thủ công.
                    </p>
                  ) : (
                    <>
                      <p className="booking-meta">
                        Hiện tại: <strong>{paymentStatuses[activePayment.status] ?? activePayment.status}</strong> · {bookingMoney(activePayment.amount, activePayment.currency)}
                        {activePayment.transaction_reference ? ` · Mã: ${activePayment.transaction_reference}` : ""}
                      </p>
                      {(activePayment.status === "PENDING" || (activePayment.status === "PAID" && detail.status === "CANCELLED")) ? (
                        <form className="admin-inline-form" onSubmit={updatePaymentStatus}>
                          <label>
                            Trạng thái thanh toán
                            <select
                              value={paymentStatusTarget}
                              onChange={(e) => setPaymentStatusTarget(e.target.value as "PAID" | "FAILED" | "REFUNDED")}
                            >
                              {activePayment.status === "PENDING" && detail.status === "CONFIRMED" && (
                                <option value="PAID">Đã thu tiền (PAID)</option>
                              )}
                              {activePayment.status === "PENDING" && <option value="FAILED">Thất bại (FAILED)</option>}
                              {activePayment.status === "PAID" && detail.status === "CANCELLED" && (
                                <option value="REFUNDED">Đã hoàn tiền (REFUNDED)</option>
                              )}
                            </select>
                          </label>
                          {paymentStatusTarget === "PAID" && (
                            <label>
                              Mã chứng từ / phiếu thu *
                              <input required minLength={3} maxLength={100} value={paymentReference} placeholder="VD: CASH-RECEIPT-0001" onChange={(e) => setPaymentReference(e.target.value)} />
                            </label>
                          )}
                          <label>
                            Ghi chú *
                            <input required minLength={1} maxLength={500} value={paymentNote} placeholder="VD: Đã kiểm tra phiếu thu thực tế" onChange={(e) => setPaymentNote(e.target.value)} />
                          </label>
                          <button type="submit" className="button primary" disabled={busy}>
                            {busy ? "Đang ghi nhận…" : "Ghi nhận thanh toán"}
                          </button>
                        </form>
                      ) : (
                        <p className="booking-meta">
                          {activePayment.status === "PENDING" && detail.status !== "CONFIRMED"
                            ? "Cần xác nhận đơn (CONFIRMED) trước khi ghi nhận PAID."
                            : "Không có thao tác thanh toán thủ công khả dụng ở trạng thái hiện tại."}
                        </p>
                      )}
                    </>
                  )}
                </div>
              </div>

              {detail.history && detail.history.length > 0 && (
                <details className="payment-history">
                  <summary>Lịch sử trạng thái đơn ({detail.history.length})</summary>
                  <ol className="booking-history">
                    {detail.history.map((h) => (
                      <li key={h.id}>
                        <div>
                          <span>{bookingStatuses[h.new_status] ?? h.new_status}{h.note ? ` — ${h.note}` : ""}</span>
                          <time dateTime={h.created_at}>{bookingDateTime(h.created_at)}</time>
                        </div>
                      </li>
                    ))}
                  </ol>
                </details>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

export function AdminUsersPanel() {
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const usersUrl = `/api/admin/users?page=${page}&limit=10`;
  const cachedUsers = peekApiPage<AdminUserRow>(usersUrl);
  const [rows, setRows] = useState<AdminUserRow[]>(cachedUsers?.data ?? []);
  const [totalPages, setTotalPages] = useState(cachedUsers?.pagination.totalPages ?? 1);
  const [total, setTotal] = useState(cachedUsers?.pagination.total ?? 0);
  const [loading, setLoading] = useState(!cachedUsers);
  const showLoading = useMinLoading(loading && !cachedUsers);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    apiPage<AdminUserRow>(`/api/admin/users?page=${page}&limit=10`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setRows(res.data);
        setTotalPages(Math.max(1, res.pagination.totalPages));
        setTotal(res.pagination.total);
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [page, reload]);

  async function toggleStatus(user: AdminUserRow) {
    if (busy) return;
    const next = user.status === "ACTIVE" ? "DISABLED" : "ACTIVE";
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/users/${user.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: next }),
      });
      setNotice(`Đã chuyển tài khoản ${user.email} sang ${next}.`);
      setReload((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-section" aria-label="Quản lý tài khoản">
      <div className="admin-section-header">
        <p className="booking-meta">Tổng cộng {total} tài khoản. Vô hiệu hóa tài khoản USER sẽ thu hồi các phiên đang đăng nhập.</p>
      </div>
      {notice && <p className="booking-notice" role="status">{notice}</p>}
      {error && <p className="booking-error" role="alert">{error}</p>}
      {showLoading ? (
        <CatLoader label="Đang tải danh sách tài khoản…" />
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Họ tên / Email</th>
                <th>Vai trò</th>
                <th>Trạng thái</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((u) => (
                <tr key={u.id}>
                  <td>#{u.id}</td>
                  <td>
                    <strong>{u.full_name}</strong>
                    <div className="booking-meta">{u.email}{u.phone ? ` · ${u.phone}` : ""}</div>
                  </td>
                  <td>{u.role}</td>
                  <td>{u.status === "ACTIVE" ? "Hoạt động" : "Đã khóa"}</td>
                  <td>
                    {u.role === "ADMIN" ? (
                      <span className="booking-meta">Không đổi Admin</span>
                    ) : (
                      <button type="button" className="button secondary" disabled={busy} onClick={() => toggleStatus(u)}>
                        {u.status === "ACTIVE" ? "Khóa tài khoản" : "Mở khóa"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {totalPages > 1 && (
        <nav className="pagination" aria-label="Phân trang tài khoản">
          <button type="button" className="button secondary" disabled={page <= 1} onClick={() => { setLoading(true); setPage(page - 1); }}>
            Trang trước
          </button>
          <span>Trang {page} / {totalPages}</span>
          <button type="button" className="button secondary" disabled={page >= totalPages} onClick={() => { setLoading(true); setPage(page + 1); }}>
            Trang sau
          </button>
        </nav>
      )}
    </section>
  );
}

