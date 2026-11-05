"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, messageOf, RequestError, todayVN } from "@/lib/client-api";
import { Icon } from "@/components/ui/icon";
import { bookingMoney } from "@/lib/booking-display";
import { AuthEntry } from "./auth-entry";
import { useSession } from "./session-provider";

type Service = "hotels" | "restaurants" | "attractions";
type Place = {
  id: number; name: string; description: string | null; address_full: string | null;
  place_images: { id: number; url: string }[];
  place_amenities: { amenities: { name: string } }[];
  hotel_details: { star_rating: number | null } | null;
};
type Option = {
  roomTypeId?: number; name?: string; available: boolean; reason?: string | null;
  unitPrice?: string | null; totalAmount?: string | null; currency?: string;
  quoteToken?: string | null; maxAdults?: number | null; maxChildren?: number | null;
  availableRooms?: number | null;
  nights?: { date: string; price: string }[];
  table?: { id: number; table_code: string; capacity: number };
  schedule?: { open_minute: number; close_minute: number; max_duration: number } | null;
  ticketType?: { id: number; name: string; price: string; description: string | null };
  availableQuantity?: number | null;
};
type Choice = { startDate: string; endDate: string; quantity: string; adults: string; children: string; startTime: string; endTime: string; guestCount: string };
type Contact = { contactName: string; contactEmail: string; contactPhone: string };
const labels = { hotels: "Khách sạn", restaurants: "Nhà hàng", attractions: "Điểm tham quan" };
const reasonText: Record<string, string> = {
  MISSING_RATE: "Chưa mở bán: thiếu giá theo ngày.", MISSING_INVENTORY: "Chưa mở bán: chưa có tồn cho đủ ngày đã chọn.",
  INSUFFICIENT_INVENTORY: "Hết chỗ hoặc không đủ số lượng đã chọn.", INSUFFICIENT_TICKETS: "Hết vé hoặc không đủ số lượng đã chọn.",
  MISSING_CAPACITY: "Chưa có thông tin sức chứa để xác nhận số khách.", CAPACITY_EXCEEDED: "Không đủ sức chứa cho số khách đã chọn.",
  OUTSIDE_SCHEDULE: "Chưa có lịch đặt phù hợp với khung giờ hoặc thời lượng này.", MISSING_SCHEDULE: "Chưa có lịch đặt cho ngày này.",
  TIME_CONFLICT: "Bàn đã có khách trong khung giờ này.", INACTIVE: "Lựa chọn đang ngừng phục vụ.", UNSUPPORTED_CURRENCY: "Chưa hỗ trợ tiền tệ này.",
};
const money = bookingMoney;
const day = (value: string) => value.slice(0, 10).split("-").reverse().join("/");
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const optionId = (o: Option) => o.roomTypeId ?? o.table?.id ?? o.ticketType?.id;
const optionName = (o: Option) => o.name ?? (o.table ? `Bàn ${o.table.table_code}` : o.ticketType?.name) ?? "Lựa chọn";
function Photo({ url, name }: { url: string; name: string }) {
  const [failed, setFailed] = useState(false);
  return failed ? null : <Image src={url} alt={name} width={720} height={420} sizes="(max-width: 768px) 100vw, 60vw" unoptimized onError={() => setFailed(true)} />;
}

export function ServiceBooking({ service, id }: { service: Service; id: number }) {
  const params = useSearchParams();
  const router = useRouter();
  const { user, setUser } = useSession();
  const [placeState, setPlaceState] = useState<{ value?: Place; error?: string; status?: number }>({});
  const [retry, setRetry] = useState(0);
  const [choice, setChoice] = useState<Choice>({ startDate: params.get("startDate") ?? "", endDate: params.get("endDate") ?? "", quantity: params.get(service === "hotels" ? "rooms" : "quantity") ?? "1", adults: params.get("adults") ?? "2", children: params.get("children") ?? "0", startTime: params.get("startTime") ?? "12:00", endTime: params.get("endTime") ?? "13:00", guestCount: params.get("guestCount") ?? "2" });
  const [options, setOptions] = useState<Option[] | null>(null);
  const [selected, setSelected] = useState<Option | null>(null);
  const [checked, setChecked] = useState<Choice | null>(null);
  const [contact, setContact] = useState<Contact | null>(null);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState<{ key: string; body: string; userId: number } | null>(null);
  const sending = useRef(false);
  const auth = useRef<HTMLDialogElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const confirmHeading = useRef<HTMLHeadingElement>(null);
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const place = placeState.value;
  const contactValue = contact ?? { contactName: user?.full_name ?? "", contactEmail: user?.email ?? "", contactPhone: user?.phone ?? "" };
  useEffect(() => {
    const controller = new AbortController();
    api<Place>(`/api/${service}/${id}`, { signal: controller.signal }).then(value => {
      if (!controller.signal.aborted) setPlaceState({ value });
    }).catch(e => {
      if (!controller.signal.aborted) setPlaceState({ error: messageOf(e), status: e instanceof RequestError ? e.status : undefined });
    });
    return () => controller.abort();
  }, [service, id, retry]);
  function showError(text: string) {
    setError(text);
    requestAnimationFrame(() => alert.current?.focus());
  }
  function change(name: keyof Choice, value: string) {
    setChoice(previous => ({ ...previous, [name]: value }));
    setSelected(null); setOptions(null); setChecked(null); setReview(false); setError(""); setNotice("");
  }
  async function checkAvailability(e?: FormEvent) {
    e?.preventDefault();
    if (sending.current || attempt) return;
    if (!choice.startDate || choice.startDate < todayVN()) return showError("Chọn ngày sử dụng từ hôm nay theo giờ Việt Nam.");
    if (service === "hotels") {
      const nights = (Date.parse(choice.endDate) - Date.parse(choice.startDate)) / 86400000;
      if (!Number.isInteger(nights) || nights < 1 || nights > 31) return showError("Ngày trả phòng phải sau ngày nhận phòng, tối đa 31 đêm.");
    }
    if (service === "restaurants" && choice.endTime <= choice.startTime) return showError("Giờ kết thúc phải sau giờ bắt đầu; chưa hỗ trợ qua nửa đêm.");
    const query: Record<string, string> = service === "hotels"
      ? { checkIn: choice.startDate, checkOut: choice.endDate, quantity: choice.quantity, adults: choice.adults, children: choice.children }
      : service === "restaurants" ? { date: choice.startDate, startTime: choice.startTime, endTime: choice.endTime, guestCount: choice.guestCount }
      : { date: choice.startDate, quantity: choice.quantity };
    sending.current = true; setBusy(true); setError(""); setOptions(null); setSelected(null); setReview(false);
    try {
      const result = await api<Option[]>(`/api/${service}/${id}/availability?${new URLSearchParams(query)}`);
      setOptions(result); setChecked({ ...choice });
    } catch (e) { showError(messageOf(e)); }
    finally { sending.current = false; setBusy(false); }
  }
  async function book() {
    if (sending.current || !selected || !checked) return;
    if (!user) { auth.current?.showModal(); return; }
    if (attempt && attempt.userId !== user.id) return showError("Yêu cầu trước thuộc tài khoản khác. Đăng nhập lại tài khoản đã gửi yêu cầu để kiểm tra đơn hoặc thử lại.");
    const common = { placeId: id, expectedQuote: selected.quoteToken };
    const item = service === "hotels"
      ? { ...common, serviceType: "HOTEL", roomTypeId: selected.roomTypeId, checkIn: checked.startDate, checkOut: checked.endDate, quantity: Number(checked.quantity), adults: Number(checked.adults), children: Number(checked.children) }
      : service === "restaurants"
        ? { ...common, serviceType: "RESTAURANT", tableId: selected.table?.id, date: checked.startDate, startTime: checked.startTime, endTime: checked.endTime, guestCount: Number(checked.guestCount) }
        : { ...common, serviceType: "ATTRACTION", ticketTypeId: selected.ticketType?.id, date: checked.startDate, quantity: Number(checked.quantity) };
    const request = attempt ?? { userId: user.id, key: crypto.randomUUID(), body: JSON.stringify({ ...contactValue, expectedTotal: service === "restaurants" ? "0" : selected.totalAmount, items: [item] }) };
    setAttempt(request); sending.current = true; setBusy(true); setError(""); setNotice("");
    try {
      const booking = await api<{ id: number }>("/api/bookings", { method: "POST", headers: { "Idempotency-Key": request.key }, body: request.body });
      // Keep the immutable attempt until navigation completes; a double click cannot create another order.
      router.push(`/bookings/${booking.id}`);
    } catch (e) {
      if (e instanceof RequestError && e.status < 500) {
        // An earlier timed-out request may already exist. Reauthentication and
        // rate-limit retries must keep its user-bound idempotency key and body.
        if (![401, 403, 429].includes(e.status)) setAttempt(null);
        if (e.status === 401) { setUser(null); auth.current?.showModal(); }
        if (e.status === 409) {
          setReview(false); setSelected(null); setOptions(null); setChecked(null);
          setNotice(e.code === "PRICE_CHANGED" ? "Giá đã thay đổi. Kiểm tra còn chỗ lại, xem giá mới và xác nhận lại trước khi đặt." : "Khả dụng đã thay đổi. Vui lòng kiểm tra và chọn lại dịch vụ.");
        }
      }
      showError(messageOf(e));
    } finally { sending.current = false; setBusy(false); }
  }
  const total = selected ? service === "restaurants" ? "0" : selected.totalAmount : null;
  return <main id="main-content" className="container booking-page" data-ui>
    <nav className="booking-actions" aria-label="Điều hướng dịch vụ"><Link className="text-link" href={`/?service=${service}&submitted=1#catalog`}>← {labels[service]}</Link><Link className="text-link" href="/bookings">Đơn của tôi</Link></nav>
    {!place ? <section className="booking-card">
      <h1>{placeState.status === 404 ? "Không tìm thấy dịch vụ" : "Chi tiết dịch vụ"}</h1>
      {placeState.error ? <><p role="alert">{placeState.error}</p><button className="button secondary" onClick={() => { setPlaceState({}); setRetry(v => v + 1); }}>Thử lại</button></> : <p role="status">Đang tải thông tin…</p>}
    </section> : <>
      <header className="booking-page-header"><div><h1>{place.name}</h1><p><Icon name="place" /> {place.address_full ?? "Địa chỉ đang cập nhật"}</p></div>{place.hotel_details?.star_rating ? <span>{place.hotel_details.star_rating} sao</span> : null}</header>
      <div className="service-layout">
        <div className="service-main">
          {place.place_images.length > 0 && <div className="service-photos">{place.place_images.slice(0, 3).map(photo => <Photo key={photo.id} url={photo.url} name={place.name} />)}</div>}
          {(place.description || place.place_amenities.length > 0) && <section className="booking-card"><h2>Thông tin dịch vụ</h2>{place.description && <details className="service-description"><summary>Xem mô tả dịch vụ</summary><p>{place.description}</p></details>}{place.place_amenities.length > 0 && <p>{place.place_amenities.map(a => a.amenities.name).join(" · ")}</p>}</section>}
          <section className="booking-card" aria-labelledby="service-availability-title">
            <h2 id="service-availability-title">{service === "hotels" ? "Chọn phòng" : service === "restaurants" ? "Chọn bàn" : "Chọn vé"}</h2>
            <form onSubmit={checkAvailability}>
              <fieldset disabled={busy || !!attempt} className="booking-fields"><legend className="sr-only">Ngày và số lượng</legend>
                <label>{service === "hotels" ? "Ngày nhận phòng" : "Ngày sử dụng"}<input name="startDate" type="date" required min={todayVN()} value={choice.startDate} onChange={e => change("startDate", e.target.value)} /></label>
                {service === "hotels" && <><label>Ngày trả phòng<input name="endDate" type="date" required min={choice.startDate || todayVN()} value={choice.endDate} onChange={e => change("endDate", e.target.value)} /></label><label>Số phòng<input name="quantity" type="number" min="1" max="100" required value={choice.quantity} onChange={e => change("quantity", e.target.value)} /></label><label>Người lớn<input name="adults" type="number" min="1" max="1000" required value={choice.adults} onChange={e => change("adults", e.target.value)} /></label><label>Trẻ em<input name="children" type="number" min="0" max="1000" required value={choice.children} onChange={e => change("children", e.target.value)} /></label></>}
                {service === "restaurants" ? <><label>Giờ bắt đầu<input name="startTime" type="time" required value={choice.startTime} onChange={e => change("startTime", e.target.value)} /></label><label>Giờ kết thúc<input name="endTime" type="time" required value={choice.endTime} onChange={e => change("endTime", e.target.value)} /></label><label>Số khách<input name="guestCount" type="number" required min="1" max="1000" value={choice.guestCount} onChange={e => change("guestCount", e.target.value)} /></label></> : service === "attractions" ? <label>Số vé<input name="quantity" type="number" required min="1" max="1000" value={choice.quantity} onChange={e => change("quantity", e.target.value)} /></label> : null}
              </fieldset>
              <button className="button secondary" disabled={busy || !!attempt}>{busy && !attempt ? "Đang kiểm tra…" : "Kiểm tra còn chỗ"}</button>
            </form>
            <p className="booking-meta">Ngày và giờ theo Việt Nam. Kết quả kiểm tra chưa giữ chỗ.</p>
            {service === "hotels" && <p className="booking-meta">Giá tính theo từng đêm và số phòng; không tính ngày trả phòng. Sức chứa người lớn/trẻ em theo cấu hình từng phòng, chưa áp dụng chính sách tuổi.</p>}
            {service === "restaurants" && <p className="booking-notice">Đặt một bàn, chưa hỗ trợ ghép bàn. Không thu tiền giữ bàn hoặc tiền cọc; tiền ăn thanh toán riêng tại nhà hàng.</p>}
            {notice && <p className="booking-notice" role="status">{notice}</p>}
            <p ref={alert} tabIndex={-1} className="booking-error" role="alert">{error}</p>
            {options && <div className="service-options" aria-live="polite">
              {options.length === 0 && <p className="booking-notice">{service === "restaurants" ? "Chưa có bàn mở đặt cho lựa chọn này." : "Chưa mở bán: chưa có loại phòng hoặc vé được cấu hình."}</p>}
              {options.map(o => <article key={optionId(o)} className={`service-option ${selected && optionId(selected) === optionId(o) ? "is-selected" : ""}`}>
                <h3>{optionName(o)}</h3>
                {service === "hotels" && <><p>Sức chứa mỗi phòng: {o.maxAdults ?? "chưa rõ"} người lớn · {o.maxChildren ?? "chưa rõ"} trẻ em</p><p>{o.availableRooms == null ? "Chưa đủ tồn theo ngày" : `Còn ${o.availableRooms} phòng cho toàn kỳ lưu trú`}</p></>}
                {o.table && <><p>Tối đa {o.table.capacity} khách/bàn</p>{o.schedule && <p>Nhận đặt {clock(o.schedule.open_minute)}–{clock(o.schedule.close_minute)} · tối đa {o.schedule.max_duration} phút</p>}</>}
                {o.ticketType && <><p>{o.ticketType.description}</p><p>{money(o.ticketType.price)}/vé · {o.availableQuantity == null ? "Chưa có tồn vé theo ngày" : `còn ${o.availableQuantity} vé`}</p></>}
                <strong>{o.available ? service === "restaurants" ? "Không trả trước" : o.totalAmount != null ? money(o.totalAmount) : "Chưa có giá" : reasonText[o.reason ?? ""] ?? "Chưa mở bán hoặc không đủ chỗ theo ngày đã chọn."}</strong>
                {o.available && <button type="button" className="button secondary" disabled={busy || !!attempt || !o.quoteToken || (service !== "restaurants" && (o.totalAmount == null || o.currency !== "VND"))} onClick={() => { setSelected(o); setReview(false); setError(""); setNotice(""); requestAnimationFrame(() => { summaryHeading.current?.focus({ preventScroll: true }); if (window.matchMedia("(max-width: 760px)").matches) summaryHeading.current?.scrollIntoView({ block: "start" }); }); }}>{selected && optionId(selected) === optionId(o) ? "Đã chọn" : "Chọn lựa chọn này"}</button>}
              </article>)}
            </div>}
          </section>
        </div>
        <aside className="booking-card service-summary" aria-labelledby="booking-summary-title">
          <h2 ref={summaryHeading} tabIndex={-1} id="booking-summary-title">Thông tin đặt dịch vụ</h2>
          {!selected || !checked ? <p>Chọn ngày, kiểm tra còn chỗ và chọn phòng, bàn hoặc vé để tiếp tục.</p> : <>
            <h3>{optionName(selected)}</h3><p>{day(checked.startDate)}{service === "hotels" ? ` → ${day(checked.endDate)}` : service === "restaurants" ? ` · ${checked.startTime}–${checked.endTime}` : ""}</p>
            <p>{service === "hotels" ? `${checked.quantity} phòng · ${checked.adults} người lớn · ${checked.children} trẻ em` : service === "restaurants" ? `1 bàn · ${checked.guestCount} khách` : `${checked.quantity} vé`}</p>
            {selected.nights && <div className="booking-price-table"><table><caption>Giá từng đêm cho {checked.quantity} phòng</caption><thead><tr><th>Đêm lưu trú</th><th>Giá/phòng</th></tr></thead><tbody>{selected.nights.map(n => <tr key={n.date}><td>{day(n.date)}</td><td>{money(n.price)}</td></tr>)}</tbody></table><p>{selected.nights.length} đêm × {checked.quantity} phòng; tổng được tính từ giá từng đêm.</p></div>}
            <div className="booking-total"><span>{service === "restaurants" ? "Tiền trả trước" : "Tổng tiền"}</span><strong>{total == null ? "Chưa có giá" : money(total)}</strong></div>
            {service === "restaurants" && <p className="booking-meta">Không bao gồm chi phí ăn uống.</p>}
            <div className="booking-policy"><p>Hủy toàn bộ đơn trước {service === "restaurants" ? `giờ ${checked.startTime}` : "00:00"} ngày {day(checked.startDate)} (giờ Việt Nam), khi đơn đang chờ xử lý hoặc đã xác nhận.</p><p>Đơn chờ xử lý giữ chỗ đến khi được hủy hoặc xử lý. Hệ thống hiện chưa tự hết hạn giữ chỗ. Đặt thành công chưa có nghĩa đã thanh toán.</p></div>
            <form onSubmit={e => { e.preventDefault(); setContact({ ...contactValue }); setReview(true); setError(""); requestAnimationFrame(() => confirmHeading.current?.focus()); }}>
              <fieldset className="booking-fields contact-fields" disabled={busy || !!attempt || review}><legend>Thông tin liên hệ</legend>
                <label>Họ và tên<input name="contactName" required maxLength={120} autoComplete="name" value={contactValue.contactName} onChange={e => setContact({ ...contactValue, contactName: e.target.value })} /></label>
                <label>Email<input name="contactEmail" type="email" required maxLength={254} autoComplete="email" value={contactValue.contactEmail} onChange={e => setContact({ ...contactValue, contactEmail: e.target.value })} /></label>
                <label>Số điện thoại<input name="contactPhone" type="tel" required pattern={"[+]?[0-9 \\(\\)\\-]{6,30}"} maxLength={30} autoComplete="tel" value={contactValue.contactPhone} onChange={e => setContact({ ...contactValue, contactPhone: e.target.value })} /></label>
              </fieldset>
              {!review && <button className="button primary" disabled={busy}>Kiểm tra thông tin</button>}
            </form>
            {review && <section className="booking-review"><h3 ref={confirmHeading} tabIndex={-1}>Xác nhận đặt dịch vụ</h3><p>{contactValue.contactName} · {contactValue.contactEmail} · {contactValue.contactPhone}</p><p>Xác nhận lựa chọn, giá và điều kiện hủy ở trên. Server sẽ kiểm tra lại giá và còn chỗ trước khi tạo đơn.</p>
              {attempt && !busy && <p role="status">Chưa xác định kết quả yêu cầu. Thử lại dùng cùng mã yêu cầu để tránh tạo trùng; bạn cũng có thể kiểm tra <Link className="text-link" href="/bookings">đơn của tôi</Link>.</p>}
              <div className="booking-actions"><button type="button" className="button primary" disabled={busy} onClick={book}>{busy ? "Đang tạo đơn…" : !user ? "Đăng nhập để xác nhận" : attempt ? "Thử lại cùng yêu cầu" : "Xác nhận đặt"}</button><button type="button" className="button secondary" disabled={busy || !!attempt} onClick={() => setReview(false)}>Sửa liên hệ</button></div>
            </section>}
          </>}
        </aside>
      </div>
    </>}
    <dialog ref={auth} className="tm-dialog auth-dialog" aria-label="Đăng nhập để đặt dịch vụ" onClick={e => { if (e.target === e.currentTarget) auth.current?.close(); }}><AuthEntry onClose={() => auth.current?.close()} /></dialog>
  </main>;
}
