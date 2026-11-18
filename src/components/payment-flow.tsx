"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api, messageOf, RequestError } from "@/lib/client-api";
import { bookingDateTime, bookingItemQuantity, bookingItemWhen, bookingMoney } from "@/lib/booking-display";
import { type Checkout, type PaymentResult, type PaymentAttempt, attemptLabels, refundLabels, paymentOptionLabel } from "@/lib/payment-display";
import { AuthEntry } from "./auth-entry";
import { useSession } from "./session-provider";
import { Icon } from "./ui/icon";

type State = { key: string; checkout?: Checkout; attempt?: PaymentAttempt; error?: Error };

function RefundDetails({ checkout, busy, onRetry }: { checkout: Checkout; busy: boolean; onRetry: () => void }) {
  const refund = checkout.refund;
  if (!refund) return null;
  return <section className="booking-card payment-refund" aria-labelledby="refund-title">
    <h2 id="refund-title">Hoàn tiền</h2>
    <p className="payment-state-label">{refundLabels[refund.status]}</p>
    <dl className="booking-definition payment-definition"><div><dt>Số tiền</dt><dd>{bookingMoney(refund.amount, refund.currency)}</dd></div><div><dt>Mã hoàn tiền</dt><dd>{refund.reference}</dd></div><div><dt>Cập nhật</dt><dd>{bookingDateTime(refund.updatedAt)}</dd></div></dl>
    {refund.status !== "SUCCEEDED" && <p>Đơn đã hủy; việc hoàn tiền được theo dõi riêng. Chỗ đã giải phóng sẽ không được giữ lại.</p>}
    {refund.canRetry && <button className="button secondary" disabled={busy} onClick={onRetry}>Thử lại hoàn tiền</button>}
  </section>;
}

function Receipt({ checkout, attempt }: { checkout: Checkout; attempt?: PaymentAttempt }) {
  const reference = attempt?.transactionReference ?? checkout.payment?.transaction_reference;
  const paidAt = attempt?.paidAt ?? checkout.payment?.paid_at;
  if ((!attempt && !["PAID", "REFUNDED"].includes(checkout.payment?.status ?? "")) || (attempt && attempt.status !== "SUCCEEDED") || !reference || !paidAt) return null;
  return <section className="booking-card payment-receipt" aria-labelledby="receipt-title">
    <h2 id="receipt-title">Biên nhận thanh toán</h2>
    <dl className="booking-definition payment-definition">
      <div><dt>Mã booking</dt><dd>{checkout.booking.booking_code}</dd></div>
      <div><dt>Mã giao dịch</dt><dd>{reference}</dd></div>
      {attempt && <div><dt>Mã tham chiếu</dt><dd>{attempt.reference}</dd></div>}
      <div><dt>Số tiền</dt><dd>{bookingMoney(attempt?.amount ?? checkout.payment!.amount, attempt?.currency ?? checkout.payment!.currency)}</dd></div>
      <div><dt>Phương thức</dt><dd>{attempt ? "Thanh toán trực tuyến" : checkout.payment?.payment_method === "PAY_AT_SERVICE" ? "Thanh toán tại cơ sở" : "Thanh toán đã ghi nhận"}</dd></div>
      <div><dt>Thời gian</dt><dd>{bookingDateTime(paidAt)} (giờ Việt Nam)</dd></div>
    </dl>
    {checkout.booking.status === "CANCELLED" && <p>Booking đã hủy. Xem trạng thái hoàn tiền bên dưới.</p>}
    <button className="button secondary payment-print" onClick={() => window.print()}>In biên nhận</button>
  </section>;
}

function PaymentHistory({ checkout }: { checkout: Checkout }) {
  if (!checkout.attempts.length) return null;
  return <section className="booking-card payment-history"><h2>Lịch sử thanh toán</h2>
    <ol className="booking-history">{checkout.attempts.map(attempt => <li key={attempt.id}>
      <div><Link className="text-link" href={`/payments/${attempt.id}`}>{attempt.reference}</Link><strong>{bookingMoney(attempt.amount, attempt.currency)}</strong></div>
      <p>{attemptLabels[attempt.status]} · {bookingDateTime(attempt.updatedAt)}</p>
    </li>)}</ol>
    {checkout.history && checkout.history.length > 0 && <details><summary>Các mốc xử lý</summary><ol className="booking-history">{checkout.history.map(event => <li key={event.id}><div><span>{event.kind === "REFUND" ? refundLabels[event.status as keyof typeof refundLabels] ?? "Cập nhật hoàn tiền" : attemptLabels[event.status as PaymentAttempt["status"]] ?? "Cập nhật giao dịch"}</span><time dateTime={event.createdAt}>{bookingDateTime(event.createdAt)}</time></div></li>)}</ol></details>}
  </section>;
}

export function PaymentFlow({ bookingId, attemptId }: { bookingId?: number; attemptId?: string }) {
  const router = useRouter();
  const { user, setUser } = useSession();
  const [state, setState] = useState<State>({ key: "" });
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [authOpen, setAuthOpen] = useState(false);
  const [pollEnded, setPollEnded] = useState(false);
  const authDialog = useRef<HTMLDialogElement>(null);
  const loginButton = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);
  const idempotency = useRef<{ userId: number; bookingId: number; key: string } | null>(null);
  const refundKey = useRef<string | null>(null);
  const key = `${bookingId ?? attemptId}:${user?.id ?? "anonymous"}`;
  const loaded = state.key === key;
  const checkout = loaded ? state.checkout : undefined;
  const attempt = loaded ? state.attempt : undefined;
  const error = loaded ? state.error : undefined;
  const needsLogin = error instanceof RequestError && error.status === 401;
  const currentId = checkout?.booking.id ?? bookingId;
  const processing = attempt?.status === "PROCESSING" || checkout?.refund?.status === "PROCESSING" || checkout?.refund?.status === "PENDING";

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let count = 0;
    async function load() {
      try {
        const data = attemptId
          ? await api<PaymentResult>(`/api/payments/${attemptId}`, { signal: controller.signal })
          : { checkout: await api<Checkout>(`/api/bookings/${bookingId}/checkout`, { signal: controller.signal }) };
        if (controller.signal.aborted) return;
        setState({ key, ...data });
        const a = "attempt" in data ? data.attempt : data.checkout.latestAttempt;
        const r = data.checkout.refund;
        if ((a?.status === "PROCESSING" || r?.status === "PROCESSING" || r?.status === "PENDING") && count++ < 10) timer = setTimeout(load, 2000);
        else setPollEnded(count > 10);
      } catch (cause) {
        if (controller.signal.aborted) return;
        setState({ key, error: cause instanceof Error ? cause : new Error(messageOf(cause)) });
        if (cause instanceof RequestError && cause.status === 401) setUser(null);
      }
    }
    void load();
    return () => { controller.abort(); if (timer) clearTimeout(timer); };
  }, [attemptId, bookingId, key, refresh, setUser]);

  function update(result: PaymentResult) { setState({ key, ...result }); setPollEnded(false); setRefresh(v => v + 1); }
  async function action(kind: "start" | "confirm" | "cancel" | "reconcile" | "refund") {
    if (pending.current || !checkout) return;
    if (!user) { setAuthOpen(true); authDialog.current?.showModal(); return; }
    pending.current = true; setBusy(true); setMutationError("");
    try {
      if (kind === "start") {
        if (!idempotency.current || idempotency.current.userId !== user.id || idempotency.current.bookingId !== checkout.booking.id)
          idempotency.current = { userId: user.id, bookingId: checkout.booking.id, key: crypto.randomUUID() };
        const result = await api<PaymentAttempt>(`/api/bookings/${checkout.booking.id}/checkout`, { method: "POST", headers: { "Idempotency-Key": idempotency.current.key }, body: JSON.stringify({ method: "ONLINE" }) });
        // URLs come from the validated server adapter, never from public query parameters.
        if (result.checkoutUrl.startsWith("/payments/")) router.push(result.checkoutUrl);
        else {
          const target = new URL(result.checkoutUrl);
          if (target.protocol !== "https:") throw new Error("Chưa thể mở trang thanh toán. Vui lòng thử lại.");
          window.location.assign(target.href);
        }
      } else if (kind === "refund") {
        refundKey.current ??= crypto.randomUUID();
        const result = await api<Checkout>(`/api/bookings/${checkout.booking.id}/refunds/retry`, { method: "POST", headers: { "Idempotency-Key": refundKey.current } });
        setState({ key, checkout: result, attempt });
        if (result.refund?.status === "FAILED") refundKey.current = null;
        setRefresh(v => v + 1);
      } else if (attemptId) {
        update(await api<PaymentResult>(`/api/payments/${attemptId}/${kind}`, { method: "POST" }));
      }
    } catch (cause) {
      setMutationError(messageOf(cause));
      if (cause instanceof RequestError && cause.status === 401) {
        setUser(null); setAuthOpen(true); authDialog.current?.showModal();
      }
      // A lost response is unresolved. Re-read the durable server state before
      // offering a new attempt, while retaining the same creation key.
      setRefresh(v => v + 1);
    } finally { pending.current = false; setBusy(false); }
  }
  const paidReceipt = attempt?.status === "SUCCEEDED" ? attempt : checkout?.attempts.find(a => a.status === "SUCCEEDED");
  return <main id="main-content" className="container booking-page payment-page" data-ui>
    <header className="booking-page-header"><div><Link className="text-link" href={currentId ? `/bookings/${currentId}` : "/bookings"}><Icon name="previous" /> Chi tiết đơn</Link><h1>{attempt ? attemptLabels[attempt.status] : "Thanh toán"}</h1><p>{attempt ? "Kết quả giao dịch được cập nhật theo thông tin đã xác nhận." : "Kiểm tra đơn và số tiền trước khi tiếp tục."}</p></div></header>
    {mutationError && <p className="booking-error" role="alert">{mutationError}</p>}
    {!loaded ? <section className="booking-card"><p role="status">Đang kiểm tra thông tin thanh toán…</p></section> : needsLogin ? <section className="booking-card"><h2>Đăng nhập để tiếp tục</h2><p>Đăng nhập bằng tài khoản đã đặt dịch vụ. Bạn sẽ trở lại đúng giao dịch này.</p><button ref={loginButton} className="button primary" onClick={() => { setAuthOpen(true); authDialog.current?.showModal(); }}>Đăng nhập / Đăng ký</button></section> : error ? <section className="booking-card"><h2>{error instanceof RequestError && error.status === 403 ? "Không thể truy cập giao dịch này" : error instanceof RequestError && error.status === 404 ? "Không tìm thấy giao dịch" : "Chưa thể tra cứu thanh toán"}</h2><p role="alert">{messageOf(error)}</p><button className="button secondary" onClick={() => setRefresh(v => v + 1)}>Tra cứu lại</button></section> : checkout ? <>
      <div className="booking-columns payment-columns">
        <div className="booking-list">
          <section className="booking-card payment-order"><h2>Thông tin đơn</h2><p className="booking-code">{checkout.booking.booking_code}</p>{checkout.booking.items.map(item => <article key={item.id} className="booking-item"><h3>{item.service_name}</h3><p>{paymentOptionLabel(item.option_name)} · {bookingItemQuantity(item)}</p><p>{bookingItemWhen(item)}</p><strong>{bookingMoney(item.subtotal, checkout.booking.currency)}</strong></article>)}
            <h3>Thông tin liên hệ</h3><p>{checkout.booking.contact_name}<br />{checkout.booking.contact_email}<br />{checkout.booking.contact_phone}</p>
          </section>
          <section className="booking-card payment-policy"><h2>Hủy và hoàn tiền</h2><p>{checkout.booking.cancellation.policy}</p>{checkout.booking.cancellation.deadline && <p>Hạn hủy: trước {bookingDateTime(checkout.booking.cancellation.deadline)} (giờ Việt Nam).</p>}<p>Đã thanh toán và còn điều kiện hủy: hoàn toàn bộ khoản đã thu. Đơn đã hủy và khoản hoàn tiền có trạng thái riêng.</p><p className="booking-meta">{checkout.booking.cancellation.holdPolicy}</p></section>
        </div>
        <div className="booking-list">
          <section className="booking-card payment-summary"><h2>{attempt?.status === "AWAITING_CONFIRMATION" ? "Xác nhận thanh toán" : "Giá trị thanh toán"}</h2><dl className="booking-definition payment-definition"><div><dt>Tổng tiền đơn</dt><dd>{bookingMoney(checkout.booking.total_amount, checkout.booking.currency)}</dd></div><div><dt>Đã thanh toán</dt><dd>{bookingMoney(checkout.paidAmount, checkout.booking.currency)}</dd></div><div className="booking-total"><dt>Còn phải trả</dt><dd><strong>{bookingMoney(checkout.outstandingAmount, checkout.booking.currency)}</strong></dd></div></dl>
            {checkout.noPrepayment ? <p className="booking-notice">Không yêu cầu thanh toán trước. Chi phí ăn uống thanh toán riêng tại nhà hàng nếu có.</p> : attempt ? <>
              <p>Mã tham chiếu: <span className="booking-code">{attempt.reference}</span></p><p>Phương thức: Thanh toán trực tuyến</p>
              {attempt.status === "AWAITING_CONFIRMATION" && <p>Vui lòng xác nhận thanh toán {bookingMoney(attempt.amount, attempt.currency)}. Phiên có hiệu lực đến {bookingDateTime(attempt.expiresAt)}.</p>}
              {attempt.status === "PROCESSING" && <p role="status">Đang xử lý và xác minh kết quả. Bạn có thể rời trang và tra cứu lại từ chi tiết đơn.</p>}
              {attempt.status === "FAILED" && <p>Thanh toán chưa hoàn tất. Bạn có thể thử lại nếu đơn vẫn còn hợp lệ.</p>}
              {attempt.status === "CANCELLED" && <p>Giao dịch đã được hủy. Đơn đặt dịch vụ vẫn được quản lý riêng.</p>}
              {attempt.status === "EXPIRED" && <p>Phiên này không còn nhận xác nhận mới. Tra cứu lại trước khi tiếp tục thanh toán.</p>}
              {attempt.status === "SUCCEEDED" && <p className="booking-notice">Thanh toán thành công: {bookingMoney(attempt.amount, attempt.currency)}.</p>}
              <div className="booking-actions">{attempt.canConfirm && <button className="button primary" disabled={busy} onClick={() => action("confirm")}>{busy ? "Đang xử lý…" : "Xác nhận thanh toán"}</button>}{attempt.canCancel && <button className="button secondary" disabled={busy} onClick={() => action("cancel")}>Hủy giao dịch</button>}{attempt.status === "PROCESSING" && <button className="button secondary" disabled={busy} onClick={() => action("reconcile")}>Tra cứu kết quả</button>}{["FAILED", "CANCELLED", "EXPIRED"].includes(attempt.status) && checkout.canPay && <Link className="button primary" href={`/bookings/${checkout.booking.id}/payment`}>Thanh toán lại</Link>}</div>
            </> : checkout.canPay && checkout.methods.length ? <form onSubmit={e => { e.preventDefault(); void action("start"); }}><fieldset className="payment-methods" disabled={busy}><legend>Chọn phương thức</legend>{checkout.methods.map(method => <label key={method.id}><input type="radio" name="paymentMethod" value={method.id} defaultChecked required />{method.label}</label>)}</fieldset><p>Khoản thanh toán dựa trên giá đã chốt trong đơn, không thêm phí hoặc tiền cọc.</p><button className="button primary" disabled={busy}>{busy ? "Đang xử lý…" : checkout.latestAttempt && ["AWAITING_CONFIRMATION", "PROCESSING"].includes(checkout.latestAttempt.status) ? "Tiếp tục thanh toán" : "Thanh toán"}</button></form> : <p>{checkout.unavailableReason ?? (paidReceipt ? "Đơn đã thanh toán." : "Đơn hiện không nhận thanh toán.")}</p>}
            {pollEnded && processing && <p role="status">Kết quả đang được xác minh. Chọn tra cứu lại để cập nhật; không cần tạo giao dịch mới.</p>}
            <div className="booking-actions"><button className="button secondary" disabled={busy} onClick={() => setRefresh(v => v + 1)}>Cập nhật kết quả</button><Link className="text-link" href={`/bookings/${checkout.booking.id}`}>Về chi tiết đơn</Link></div>
          </section>
          {(paidReceipt || ["PAID", "REFUNDED"].includes(checkout.payment?.status ?? "")) && <Receipt checkout={checkout} attempt={paidReceipt} />}
          <RefundDetails checkout={checkout} busy={busy} onRetry={() => action("refund")} />
        </div>
      </div>
      <PaymentHistory checkout={checkout} />
      <nav className="booking-actions payment-footer-links" aria-label="Quản lý đơn"><Link className="text-link" href={`/bookings/${checkout.booking.id}`}>Chi tiết đơn</Link><Link className="text-link" href="/bookings">Danh sách đơn</Link></nav>
    </> : null}
    <dialog ref={authDialog} className="tm-dialog auth-dialog" aria-label="Đăng nhập để tiếp tục thanh toán" onClose={() => { setAuthOpen(false); loginButton.current?.focus(); }} onClick={e => { if (e.target === e.currentTarget) authDialog.current?.close(); }}>{authOpen && <AuthEntry onClose={() => authDialog.current?.close()} />}</dialog>
  </main>;
}

export function BookingPaymentPanel({ bookingId }: { bookingId: number }) {
  const { user } = useSession();
  const [loaded, setLoaded] = useState<{ key: string; value?: Checkout; error?: string }>({ key: "" });
  const [retry, setRetry] = useState(0);
  const key = `${bookingId}:${user?.id ?? "anonymous"}`;
  useEffect(() => {
    const controller = new AbortController();
    api<Checkout>(`/api/bookings/${bookingId}/checkout`, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setLoaded({ key, value });
    }).catch(e => { if (!controller.signal.aborted) setLoaded({ key, error: messageOf(e) }); });
    return () => controller.abort();
  }, [bookingId, key, retry]);
  const checkout = loaded.key === key ? loaded.value : undefined;
  return <div className="booking-payment-panel">
    {!checkout ? <><p role="status">{loaded.key === key && loaded.error ? loaded.error : "Đang kiểm tra thanh toán…"}</p>{loaded.error && <button className="button secondary" onClick={() => setRetry(v => v + 1)}>Tra cứu lại</button>}</> : <>
      {checkout.noPrepayment ? <p>Không yêu cầu thanh toán trước.</p> : <><p>Đã thanh toán: {bookingMoney(checkout.paidAmount, checkout.booking.currency)}</p><p>Còn phải trả: {bookingMoney(checkout.outstandingAmount, checkout.booking.currency)}</p>{checkout.latestAttempt && <p>{attemptLabels[checkout.latestAttempt.status]}</p>}</>}
      {checkout.refund && <p>{refundLabels[checkout.refund.status]} · {bookingMoney(checkout.refund.amount, checkout.refund.currency)}</p>}
      {!checkout.noPrepayment && <Link className={`button ${checkout.canPay ? "primary" : "secondary"}`} href={`/bookings/${bookingId}/payment`}>{checkout.canPay ? "Thanh toán" : checkout.attempts.some(a => a.status === "SUCCEEDED") ? "Biên nhận và giao dịch" : "Xem giao dịch"}</Link>}
    </>}
  </div>;
}
