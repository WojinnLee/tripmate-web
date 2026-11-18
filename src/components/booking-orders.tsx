"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { api, apiPage, messageOf, RequestError } from "@/lib/client-api";
import {
  type Booking,
  type BookingItem,
  bookingDate,
  bookingDateTime,
  bookingItemQuantity,
  bookingItemWhen,
  bookingMoney,
  bookingStatuses,
  paymentStatuses,
} from "@/lib/booking-display";
import { AuthEntry } from "./auth-entry";
import { useSession } from "./session-provider";
import { Icon } from "./ui/icon";
import { BookingPaymentPanel } from "./payment-flow";
import { paymentOptionLabel } from "@/lib/payment-display";

type Loaded = {
  key: string;
  booking?: Booking;
  rows?: Booking[];
  totalPages?: number;
  total?: number;
  error?: Error;
};
type Night = { date: string; price: string; currency: string };

function nightlyPrices(snapshot: unknown): Night[] {
  const value = Array.isArray(snapshot)
    ? snapshot
    : snapshot && typeof snapshot === "object" && "nights" in snapshot
      ? snapshot.nights
      : [];
  if (!Array.isArray(value)) return [];
  return value.filter((night): night is Night =>
    !!night && typeof night === "object" &&
    typeof night.date === "string" && typeof night.price === "string" &&
    typeof night.currency === "string",
  );
}

function GuestSnapshot({ snapshot }: { snapshot: unknown }) {
  if (!snapshot || typeof snapshot !== "object" || Array.isArray(snapshot)) return null;
  if (!("adults" in snapshot) || typeof snapshot.adults !== "number") return null;
  return <p>{snapshot.adults} người lớn{"children" in snapshot && typeof snapshot.children === "number" ? ` · ${snapshot.children} trẻ em` : ""}</p>;
}

function ItemDetail({ item, currency }: { item: BookingItem; currency: string }) {
  const nights = item.service_type === "HOTEL" ? nightlyPrices(item.pricing_snapshot) : [];
  return (
    <article className="booking-item">
      <h3>{item.service_name}</h3>
      <p>{paymentOptionLabel(item.option_name)}</p>
      <p>{bookingItemWhen(item)} · {bookingItemQuantity(item)}</p>
      {item.service_type === "HOTEL" && (
        <>
          <GuestSnapshot snapshot={item.pricing_snapshot} />
          <p className="booking-meta">Ngày trả phòng không tính là một đêm lưu trú.</p>
          {nights.length > 0 && (
            <table className="booking-price-table">
              <caption>Giá từng đêm đã chốt, cho một phòng</caption>
              <thead><tr><th scope="col">Đêm lưu trú</th><th scope="col">Giá / phòng</th></tr></thead>
              <tbody>{nights.map((night) => <tr key={night.date}><td>{bookingDate(night.date)}</td><td>{bookingMoney(night.price, night.currency)}</td></tr>)}</tbody>
            </table>
          )}
          <p>Một phòng cho cả kỳ: {bookingMoney(item.unit_price, currency)} × {item.quantity} phòng</p>
        </>
      )}
      {item.service_type === "ATTRACTION" && <p>Đơn giá: {bookingMoney(item.unit_price, currency)} × {item.quantity} vé</p>}
      {item.service_type === "RESTAURANT" && <p>Không thu tiền đặt bàn. Tiền ăn thanh toán riêng tại nhà hàng.</p>}
      <p className="booking-total"><span>Thành tiền</span><strong>{bookingMoney(item.subtotal, currency)}</strong></p>
    </article>
  );
}

function PaymentSummary({ booking }: { booking: Booking }) {
  if (!booking.payments.length)
    return <p>{/^0(?:\.0{1,2})?$/.test(booking.total_amount) ? "Không yêu cầu trả trước cho đơn này." : "Chưa ghi nhận giao dịch thanh toán."}</p>;
  return (
    <>
      {booking.payments.map((payment) => <p key={payment.id}>{paymentStatuses[payment.status] ?? payment.status} · {bookingMoney(payment.amount, payment.currency)}</p>)}
      {booking.status === "CANCELLED" && booking.payments.some((payment) => payment.status === "PAID") && <p>Đơn đã hủy; giao dịch đã thu đang chờ xử lý hoàn tiền. Hủy đơn không tự động hoàn tiền.</p>}
    </>
  );
}

export function BookingOrders({ bookingId }: { bookingId?: number }) {
  const { user, setUser } = useSession();
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ key: "" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const authDialog = useRef<HTMLDialogElement>(null);
  const cancelDialog = useRef<HTMLDialogElement>(null);
  const cancelTrigger = useRef<HTMLButtonElement>(null);
  const loginTrigger = useRef<HTMLButtonElement>(null);
  const pageHeading = useRef<HTMLHeadingElement>(null);
  const pending = useRef(false);
  const key = `${bookingId ?? "list"}:${page}:${retry}:${user?.id ?? "anonymous"}`;
  const loading = loaded.key !== key;
  const booking = loading ? undefined : loaded.booking;
  const error = loading ? undefined : loaded.error;
  const needsLogin = error instanceof RequestError && error.status === 401;

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    const load = bookingId
      ? api<Booking>(`/api/bookings/${bookingId}`, options).then((value) => ({ key, booking: value }))
      : apiPage<Booking>(`/api/bookings?limit=10&page=${page}`, options).then((value) => ({ key, rows: value.data, totalPages: value.pagination.totalPages, total: value.pagination.total }));
    load.then((value) => {
      if (!controller.signal.aborted) setLoaded(value);
    }).catch((cause: unknown) => {
      if (controller.signal.aborted) return;
      setLoaded({ key, error: cause instanceof Error ? cause : new Error(messageOf(cause)) });
      if (cause instanceof RequestError && cause.status === 401 && user) setUser(null);
    });
    return () => controller.abort();
  }, [bookingId, page, key, setUser, user]);

  useEffect(() => {
    if (!notice || booking?.status !== "CANCELLED") return;
    // Close after React has removed the old cancellation trigger. Returning
    // focus before that commit can leave focus on a node that is then removed.
    cancelDialog.current?.close();
    const frame = requestAnimationFrame(() => pageHeading.current?.focus({ preventScroll: true }));
    return () => cancelAnimationFrame(frame);
  }, [notice, booking?.status]);

  function reload() {
    setMutationError("");
    setRetry((value) => value + 1);
  }

  async function cancelBooking() {
    if (!booking || pending.current) return;
    pending.current = true;
    setBusy(true);
    setMutationError("");
    try {
      const result = await api<Booking>(`/api/bookings/${booking.id}/cancel`, { method: "PATCH" });
      setLoaded({ key, booking: result });
      setNotice("Đã hủy đơn. Chỗ đã giữ được giải phóng theo quy tắc của dịch vụ.");
    } catch (cause) {
      setMutationError(messageOf(cause));
      cancelDialog.current?.close();
      if (cause instanceof RequestError && cause.status === 401) setUser(null);
      else if (cause instanceof RequestError && cause.status === 409) setRetry((value) => value + 1);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <main id="main-content" className="container booking-page" data-ui>
      <div className="booking-page-header">
        <div>
          <Link className="text-link" href={bookingId ? "/bookings" : "/"}><Icon name="previous" /> {bookingId ? "Đơn đặt dịch vụ của tôi" : "Khám phá dịch vụ"}</Link>
          <h1 ref={pageHeading} tabIndex={-1}>{bookingId ? "Chi tiết đơn" : "Đơn đặt dịch vụ của tôi"}</h1>
          <p>{bookingId ? "Thông tin và giá được lưu tại thời điểm đặt." : "Theo dõi dịch vụ đã đặt và điều kiện hủy của từng đơn."}</p>
        </div>
        {!loading && !needsLogin && !error && <button className="button secondary" onClick={reload} disabled={busy}><Icon name="retry" /> Cập nhật</button>}
      </div>

      {notice && user && <p className="booking-notice" role="status">{notice}</p>}
      {mutationError && <p className="booking-error" role="alert">{mutationError}</p>}
      {loading ? <section className="booking-card"><p role="status">Đang tải đơn đặt dịch vụ…</p></section> : needsLogin ? (
        <section className="booking-card">
          <h2>Đăng nhập để quản lý đơn</h2>
          <p>Đăng nhập bằng tài khoản đã đặt dịch vụ. Bạn sẽ tiếp tục tại trang này.</p>
          <button ref={loginTrigger} className="button primary" onClick={() => { setAuthOpen(true); authDialog.current?.showModal(); }}>Đăng nhập / Đăng ký</button>
        </section>
      ) : error ? (
        <section className="booking-card">
          <h2>{error instanceof RequestError && error.status === 404 ? "Không tìm thấy đơn" : error instanceof RequestError && error.status === 403 ? "Không thể truy cập đơn này" : "Chưa tải được đơn"}</h2>
          <p role="alert">{messageOf(error)}</p>
          <div className="booking-actions"><button className="button secondary" onClick={reload}>Thử lại</button><Link className="text-link" href="/bookings">Về danh sách đơn của tôi</Link></div>
        </section>
      ) : booking ? (
        <>
          <section className="booking-card booking-row-top">
            <div><h2 className="booking-code">{booking.booking_code}</h2><p className="booking-meta">Tạo lúc {bookingDateTime(booking.created_at)} · giờ Việt Nam</p></div>
            <span className={`booking-status status-${booking.status.toLowerCase()}`}>{bookingStatuses[booking.status] ?? booking.status}</span>
          </section>
          <div className="booking-columns">
            <section className="booking-card"><h2>Dịch vụ đã đặt</h2>{booking.items.map((item) => <ItemDetail key={item.id} item={item} currency={booking.currency} />)}</section>
            <div className="booking-list">
              <section className="booking-card">
                <h2>Thông tin liên hệ</h2>
                <dl className="booking-definition"><div><dt>Họ tên</dt><dd>{booking.contact_name}</dd></div><div><dt>Email</dt><dd>{booking.contact_email}</dd></div><div><dt>Số điện thoại</dt><dd>{booking.contact_phone}</dd></div></dl>
              </section>
              <section className="booking-card">
                <h2>Giá trị đơn</h2>
                <p className="booking-total"><span>Tổng tiền</span><strong>{bookingMoney(booking.total_amount, booking.currency)}</strong></p>
                <h3>Thanh toán</h3><BookingPaymentPanel key={`${booking.id}:${booking.status}`} bookingId={booking.id} />
              </section>
              <section className="booking-card booking-policy">
                <h2>Điều kiện hủy</h2>
                <p>{booking.cancellation.policy}</p>
                {booking.cancellation.deadline && <p>Hạn hủy: trước {bookingDateTime(booking.cancellation.deadline)} (giờ Việt Nam).</p>}
                {booking.cancellation.reason && <p>{booking.cancellation.reason}</p>}
                <p className="booking-meta">{booking.cancellation.holdPolicy}</p>
                {booking.cancellation.canCancel && <button ref={cancelTrigger} className="button secondary" disabled={busy} onClick={() => cancelDialog.current?.showModal()}>Hủy đơn đặt dịch vụ</button>}
              </section>
            </div>
          </div>
          <section className="booking-card">
            <h2>Lịch sử trạng thái đơn</h2>
            {booking.history?.length ? <ol className="booking-history">{booking.history.map((event) => <li key={event.id}><div><strong>{bookingStatuses[event.new_status] ?? event.new_status}</strong><time dateTime={event.created_at}>{bookingDateTime(event.created_at)}</time></div>{event.note && <p>{event.note}</p>}</li>)}</ol> : <p>Chưa có lịch sử trạng thái.</p>}
          </section>
        </>
      ) : (
        <>
          <p className="booking-meta">{loaded.total ?? 0} đơn đặt dịch vụ</p>
          {!loaded.rows?.length ? <section className="booking-card"><h2>{page > 1 ? "Trang này chưa có đơn" : "Bạn chưa có đơn đặt dịch vụ"}</h2><p>Chọn khách sạn, nhà hàng hoặc vé tham quan để bắt đầu.</p><Link className="button primary" href="/#search">Tìm dịch vụ</Link></section> : (
            <div className="booking-list">{loaded.rows.map((row) => (
              <article className="booking-card booking-row" key={row.id}>
                <div className="booking-row-top"><h2><Link href={`/bookings/${row.id}`}>{row.booking_code}</Link></h2><span className={`booking-status status-${row.status.toLowerCase()}`}>{bookingStatuses[row.status] ?? row.status}</span></div>
                {row.items.map((item) => <div key={item.id}><strong>{item.service_name}</strong><p>{item.option_name} · {bookingItemQuantity(item)} · {bookingItemWhen(item)}</p></div>)}
                <div className="booking-row-top"><div><strong>{bookingMoney(row.total_amount, row.currency)}</strong><PaymentSummary booking={row} /></div><Link className="button secondary" href={`/bookings/${row.id}`}>Xem chi tiết đơn</Link></div>
              </article>
            ))}</div>
          )}
          {(page > 1 || (loaded.totalPages ?? 0) > 1) && <nav className="booking-actions" aria-label="Phân trang đơn đặt dịch vụ"><button className="button secondary" disabled={page === 1} onClick={() => setPage((value) => value - 1)}>Trước</button><span>Trang {page} / {Math.max(1, loaded.totalPages ?? 1)}</span><button className="button secondary" disabled={page >= (loaded.totalPages ?? 1)} onClick={() => setPage((value) => value + 1)}>Tiếp</button></nav>}
        </>
      )}

      <dialog ref={authDialog} className="tm-dialog auth-dialog" aria-label="Đăng nhập để quản lý đơn" onClose={() => { setAuthOpen(false); loginTrigger.current?.focus(); }} onClick={(event) => { if (event.target === event.currentTarget) authDialog.current?.close(); }}>
        {authOpen && <AuthEntry onClose={() => authDialog.current?.close()} />}
      </dialog>
      <dialog ref={cancelDialog} className="tm-dialog booking-cancel-dialog" aria-labelledby="cancel-booking-title" onCancel={(event) => { if (busy) event.preventDefault(); }} onClose={() => requestAnimationFrame(() => (cancelTrigger.current ?? pageHeading.current)?.focus({ preventScroll: true }))}>
        <h2 id="cancel-booking-title">Hủy đơn đặt dịch vụ?</h2>
        <p>Toàn bộ dịch vụ trong đơn {booking?.booking_code} sẽ bị hủy và chỗ đã giữ sẽ được giải phóng.</p>
        {booking?.payments.some((payment) => payment.status === "PAID") && <p>Số tiền dự kiến hoàn: {bookingMoney(booking.cancellation.refundEligibleAmount ?? "0", booking.currency)}. Đơn đã hủy và tiến trình hoàn tiền được cập nhật riêng trong chi tiết đơn.</p>}
        <div className="booking-actions"><button autoFocus className="button secondary" disabled={busy} onClick={() => cancelDialog.current?.close()}>Giữ lại đơn</button><button className="button primary" disabled={busy} onClick={cancelBooking}>{busy ? "Đang hủy…" : "Xác nhận hủy đơn"}</button></div>
      </dialog>
    </main>
  );
}
