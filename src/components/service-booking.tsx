"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api, messageOf, RequestError, todayVN } from "@/lib/client-api";
import { Icon } from "@/components/ui/icon";
import { bookingMoney } from "@/lib/booking-display";
import { applyMemberDiscountDecimalString } from "@/lib/member-discount";
import { AuthEntry } from "./auth-entry";
import { useSession } from "./session-provider";
import { BentoGallery, normalizeGalleryImageKey, type BentoGalleryHandle, type GalleryPhoto } from "./service-gallery";
import { ServiceReviewsSection, type EngagementSummarySync } from "./service-reviews";
import { ServiceLocationCard, ServiceMiniMapCard } from "./trip-route-map";

type Service = "hotels" | "restaurants" | "attractions";

type RoomTypeMeta = {
  id: number;
  name: string;
  area_m2: string | number | null;
  max_adults: number | null;
  max_children: number | null;
  bed_type: string | null;
  view: string | null;
  reference_price: string | number | null;
  currency: string | null;
  price_is_demo?: boolean;
  room_images: { id: number; url: string }[];
};

type TicketTypeMeta = {
  id: number;
  name: string;
  description: string | null;
  price: string;
  currency: string;
};

type Place = {
  id: number;
  destination_id?: number | null;
  name: string;
  description: string | null;
  address_full: string | null;
  latitude?: string | number | null;
  longitude?: string | number | null;
  website?: string | null;
  opening_hours?: string | null;
  opening_hours_is_demo?: boolean;
  source_rating?: string | number | null;
  source_rating_scale?: number | null;
  source_review_count?: number | null;
  destinations?: { id: number; name: string; slug: string } | null;
  data_sources?: { name: string; attribution: string | null } | null;
  place_images: { id: number; url: string }[];
  place_contacts?: { id: number; contact_type: string; value: string; display_value: string | null }[];
  place_amenities: { amenities: { name: string } }[];
  hotel_details: {
    star_rating: number | null;
    check_in_time?: string | null;
    check_out_time?: string | null;
    total_room_count?: number | null;
    floor_count?: number | null;
    room_types?: RoomTypeMeta[];
  } | null;
  restaurant_details?: {
    cuisine_text: string | null;
    average_cost_per_person: string | number | null;
    currency: string | null;
  } | null;
  attraction_details?: {
    original_category: string | null;
    ticket_price: string | number | null;
    currency: string | null;
    price_is_demo?: boolean;
    attraction_categories: { name: string } | null;
  } | null;
};

type Option = {
  roomTypeId?: number;
  name?: string;
  available: boolean;
  reason?: string | null;
  unitPrice?: string | null;
  totalAmount?: string | null;
  originalTotalAmount?: string | null;
  discountPercent?: number;
  currency?: string;
  quoteToken?: string | null;
  maxAdults?: number | null;
  maxChildren?: number | null;
  availableRooms?: number | null;
  nights?: { date: string; price: string }[];
  table?: { id: number; table_code: string; capacity: number };
  schedule?: { open_minute: number; close_minute: number; max_duration: number } | null;
  ticketType?: { id: number; name: string; price: string; description: string | null };
  availableQuantity?: number | null;
};

type Choice = {
  startDate: string;
  endDate: string;
  quantity: string;
  adults: string;
  children: string;
  startTime: string;
  endTime: string;
  guestCount: string;
};

type Contact = { contactName: string; contactEmail: string; contactPhone: string };
type SeatingArea = "Không ưu tiên" | "Trong nhà" | "Ngoài trời" | "Phòng riêng";

const labels: Record<Service, string> = {
  hotels: "Khách sạn",
  restaurants: "Nhà hàng",
  attractions: "Điểm tham quan",
};

const reasonText: Record<string, string> = {
  MISSING_RATE: "Chưa mở bán: thiếu giá theo ngày.",
  MISSING_INVENTORY: "Chưa mở bán: chưa có tồn cho đủ ngày đã chọn.",
  INSUFFICIENT_INVENTORY: "Hết chỗ hoặc không đủ số lượng đã chọn.",
  INSUFFICIENT_TICKETS: "Hết vé hoặc không đủ số lượng đã chọn.",
  MISSING_CAPACITY: "Chưa có thông tin sức chứa để xác nhận số khách.",
  CAPACITY_EXCEEDED: "Không đủ sức chứa cho số khách đã chọn.",
  OUTSIDE_SCHEDULE: "Chưa có lịch đặt phù hợp với khung giờ hoặc thời lượng này.",
  MISSING_SCHEDULE: "Chưa có lịch đặt cho ngày này.",
  TIME_CONFLICT: "Bàn đã có khách trong khung giờ này.",
  INACTIVE: "Lựa chọn đang ngừng phục vụ.",
  UNSUPPORTED_CURRENCY: "Chưa hỗ trợ tiền tệ này.",
};

const lunchSlots = ["11:00", "11:30", "12:00", "12:30", "13:00"];
const dinnerSlots = ["17:30", "18:00", "18:30", "19:00", "19:30", "20:00"];
const seatingOptions: SeatingArea[] = ["Không ưu tiên", "Trong nhà", "Ngoài trời", "Phòng riêng"];

const money = bookingMoney;
const day = (value: string) => value.slice(0, 10).split("-").reverse().join("/");
const clock = (minute: number) =>
  `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const optionId = (o: Option) => o.roomTypeId ?? o.table?.id ?? o.ticketType?.id;
const optionName = (o: Option) =>
  o.name ?? (o.table ? `Bàn ${o.table.table_code}` : o.ticketType?.name) ?? "Lựa chọn";

function addDaysVN(baseYmd: string, offset: number): string {
  const ms = Date.parse(`${baseYmd}T00:00:00Z`);
  if (Number.isNaN(ms)) return baseYmd;
  return new Date(ms + offset * 86400000).toISOString().slice(0, 10);
}

function addMinutesToTime(hhmm: string, deltaMinutes: number): string {
  const match = /^(\d{2}):(\d{2})$/.exec(hhmm);
  if (!match) return "13:00";
  const total = Math.min(23 * 60 + 59, Number(match[1]) * 60 + Number(match[2]) + deltaMinutes);
  return clock(total);
}

function formatUtcTime(iso?: string | null): string | null {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

function safeHttpUrl(raw?: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function RoomThumb({
  url,
  alt,
  onClick,
}: {
  url?: string | null;
  alt: string;
  onClick?: () => void;
}) {
  const [failed, setFailed] = useState(false);
  const effectiveUrl = !url || failed ? "/images/demo/room-1.svg" : url;
  return (
    <div className="room-matrix-thumb">
      <Image
        src={effectiveUrl}
        alt={alt}
        fill
        sizes="(max-width: 760px) 100vw, 280px"
        unoptimized
        onError={() => {
          if (!failed) setFailed(true);
        }}
      />
      {onClick ? (
        <button
          type="button"
          className="room-thumb-zoom-btn"
          aria-label={`Xem chi tiết ảnh phòng ${alt}`}
          onClick={onClick}
        >
          <Icon name="expandImage" size={16} />
        </button>
      ) : null}
    </div>
  );
}

function ServiceLoadingSkeleton() {
  return (
    <div className="bento-skeleton-wrap" role="status" aria-label="Đang tải thông tin dịch vụ">
      <div className="bento-skeleton-card bento-skeleton-header" />
      <div className="bento-skeleton-gallery">
        <div className="bento-skeleton-card bento-skeleton-hero" />
        <div className="bento-skeleton-card bento-skeleton-side" />
      </div>
      <div className="bento-skeleton-overview">
        <div className="bento-skeleton-card" />
        <div className="bento-skeleton-card" />
      </div>
      <p className="booking-meta">Đang tải thông tin dịch vụ…</p>
    </div>
  );
}

export function ServiceBooking({ service, id }: { service: Service; id: number }) {
  const params = useSearchParams();
  const { user, setUser, syncFavorite } = useSession();
  const today = todayVN();

  const initialStart =
    params.get("startDate") ??
    (service === "attractions" || service === "restaurants" ? today : "");
  const initialStartTime = params.get("startTime") ?? "18:00";
  const initialEndTime =
    params.get("endTime") ?? addMinutesToTime(initialStartTime, 60);

  const [placeState, setPlaceState] = useState<{ value?: Place; error?: string; status?: number }>({});
  const [ticketCatalog, setTicketCatalog] = useState<TicketTypeMeta[]>([]);
  const [retry, setRetry] = useState(0);
  const [choice, setChoice] = useState<Choice>({
    startDate: initialStart,
    endDate: params.get("endDate") ?? "",
    quantity: params.get(service === "hotels" ? "rooms" : "quantity") ?? "1",
    adults: params.get("adults") ?? "2",
    children: params.get("children") ?? "0",
    startTime: initialStartTime,
    endTime: initialEndTime,
    guestCount: params.get("guestCount") ?? "2",
  });
  const [seatingArea, setSeatingArea] = useState<SeatingArea>("Không ưu tiên");
  const [options, setOptions] = useState<Option[] | null>(null);
  const [selected, setSelected] = useState<Option | null>(null);
  const [checked, setChecked] = useState<Choice | null>(null);
  const [contact, setContact] = useState<Contact | null>(null);
  const [review, setReview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState<{ key: string; body: string; userId: number } | null>(null);

  // UI interactive states
  const [descExpanded, setDescExpanded] = useState(false);
  const [amenitiesExpanded, setAmenitiesExpanded] = useState(false);
  const [activeAnchor, setActiveAnchor] = useState<string>("service-overview");
  const [engagementSummary, setEngagementSummary] = useState<EngagementSummarySync | null>(null);
  const [favoriteSync, setFavoriteSync] = useState<{ isFavorited: boolean; favoriteCount: number } | null>(null);
  const [favBusy, setFavBusy] = useState(false);

  const sending = useRef(false);
  const autoAbortRef = useRef<AbortController | null>(null);
  const auth = useRef<HTMLDialogElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const confirmHeading = useRef<HTMLHeadingElement>(null);
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const availabilitySection = useRef<HTMLElement>(null);
  const galleryRef = useRef<BentoGalleryHandle>(null);

  const place = placeState.value;
  const contactValue = contact ?? {
    contactName: user?.full_name ?? "",
    contactEmail: user?.email ?? "",
    contactPhone: user?.phone ?? "",
  };

  // Load main place details (+ ticket catalog for attractions in parallel)
  useEffect(() => {
    const controller = new AbortController();
    api<Place>(`/api/${service}/${id}`, { signal: controller.signal })
      .then((value) => {
        if (!controller.signal.aborted) setPlaceState({ value });
      })
      .catch((e) => {
        if (!controller.signal.aborted) {
          setPlaceState({
            error: messageOf(e),
            status: e instanceof RequestError ? e.status : undefined,
          });
        }
      });

    if (service === "attractions") {
      api<TicketTypeMeta[]>(`/api/attractions/${id}/tickets`, { signal: controller.signal })
        .then((tickets) => {
          if (!controller.signal.aborted && Array.isArray(tickets)) {
            setTicketCatalog(tickets);
          }
        })
        .catch(() => { });
    }

    return () => controller.abort();
  }, [service, id, retry]);

  // Helper to run non-blocking auto availability check (for attractions/initial URL queries)
  const runAutoAvailability = useCallback(
    (targetChoice: Choice) => {
      if (attempt) return;
      if (!targetChoice.startDate || targetChoice.startDate < todayVN()) return;
      if (service === "hotels") {
        const nights = (Date.parse(targetChoice.endDate) - Date.parse(targetChoice.startDate)) / 86400000;
        if (!Number.isInteger(nights) || nights < 1 || nights > 31) return;
      }
      if (service === "restaurants" && targetChoice.endTime <= targetChoice.startTime) return;

      autoAbortRef.current?.abort();
      const controller = new AbortController();
      autoAbortRef.current = controller;

      const query: Record<string, string> =
        service === "hotels"
          ? {
            checkIn: targetChoice.startDate,
            checkOut: targetChoice.endDate,
            quantity: targetChoice.quantity,
            adults: targetChoice.adults,
            children: targetChoice.children,
          }
          : service === "restaurants"
            ? {
              date: targetChoice.startDate,
              startTime: targetChoice.startTime,
              endTime: targetChoice.endTime,
              guestCount: targetChoice.guestCount,
            }
            : { date: targetChoice.startDate, quantity: targetChoice.quantity };

      api<Option[]>(`/api/${service}/${id}/availability?${new URLSearchParams(query)}`, {
        signal: controller.signal,
      })
        .then((result) => {
          if (controller.signal.aborted) return;
          setOptions(result);
          setChecked({ ...targetChoice });
          setError("");
        })
        .catch(() => { });
    },
    [attempt, id, service],
  );

  // Auto-load ticket options for attractions on initial mount once place is ready
  useEffect(() => {
    if (!place || service !== "attractions") return;
    if (options !== null || !choice.startDate) return;
    runAutoAvailability(choice);
    return () => autoAbortRef.current?.abort();
    // Only auto-trigger once when place first resolves
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [place?.id, service]);

  // Re-sync member discount after user logs in
  useEffect(() => {
    if (!checked || !user) return;
    const needsDiscountSync =
      service !== "restaurants" &&
      options?.some((o) => o.available && o.discountPercent !== 5);
    if (!needsDiscountSync) return;
    const query: Record<string, string> =
      service === "hotels"
        ? {
          checkIn: checked.startDate,
          checkOut: checked.endDate,
          quantity: checked.quantity,
          adults: checked.adults,
          children: checked.children,
        }
        : { date: checked.startDate, quantity: checked.quantity };
    const controller = new AbortController();
    api<Option[]>(`/api/${service}/${id}/availability?${new URLSearchParams(query)}`, {
      signal: controller.signal,
    })
      .then((result) => {
        if (controller.signal.aborted) return;
        setOptions(result);
        setSelected((prev) =>
          prev ? result.find((o) => optionId(o) === optionId(prev)) ?? null : null,
        );
      })
      .catch(() => { });
    return () => controller.abort();
  }, [user, checked, options, service, id]);

  // Focus & mobile-scroll the booking summary heading whenever a new option is selected
  const selectedId = selected ? optionId(selected) : null;
  useEffect(() => {
    if (selectedId == null || review) return;
    const frame = requestAnimationFrame(() => {
      summaryHeading.current?.focus({ preventScroll: true });
      if (window.matchMedia("(max-width: 760px)").matches) {
        summaryHeading.current?.scrollIntoView({ block: "start" });
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [selectedId, review]);

  // IntersectionObserver for sticky anchor tab active state
  useEffect(() => {
    if (!place) return;
    const ids = [
      "service-overview",
      "service-availability-title",
      "service-highlights-amenities",
      "service-location-title",
      "service-reviews-title",
    ];
    const elements = ids
      .map((elId) => document.getElementById(elId))
      .filter((el): el is HTMLElement => Boolean(el));
    if (!elements.length || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (visible[0]?.target.id) {
          setActiveAnchor(visible[0].target.id);
        }
      },
      { rootMargin: "-110px 0px -65% 0px", threshold: 0 },
    );
    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [place]);

  const handleEngagementChange = useCallback((sync: EngagementSummarySync) => {
    setEngagementSummary(sync);
    setFavoriteSync({
      isFavorited: sync.isFavorited,
      favoriteCount: sync.favoriteCount,
    });
  }, []);

  async function handleHeaderFavoriteToggle() {
    if (!user) {
      auth.current?.showModal();
      return;
    }
    if (favBusy) return;
    setFavBusy(true);
    try {
      const current = favoriteSync?.isFavorited ?? engagementSummary?.isFavorited ?? false;
      const res = await api<{ placeId: number; isFavorited: boolean; favoriteCount: number }>(
        "/api/favorites",
        {
          method: "POST",
          body: JSON.stringify({ placeId: id, favorite: !current }),
        },
      );
      setFavoriteSync({
        isFavorited: res.isFavorited,
        favoriteCount: res.favoriteCount,
      });
      syncFavorite(id, res.isFavorited);
    } catch (cause) {
      if (cause instanceof RequestError && cause.status === 401) {
        setUser(null);
        auth.current?.showModal();
      }
    } finally {
      setFavBusy(false);
    }
  }

  function showError(text: string) {
    setError(text);
    requestAnimationFrame(() => alert.current?.focus());
  }

  function change(name: keyof Choice, value: string) {
    setChoice((previous) => ({ ...previous, [name]: value }));
    setSelected(null);
    setOptions(null);
    setChecked(null);
    setReview(false);
    setError("");
    setNotice("");
  }

  function selectAttractionDate(nextDate: string) {
    const next = { ...choice, startDate: nextDate };
    setChoice(next);
    setSelected(null);
    setReview(false);
    setError("");
    setNotice("");
    runAutoAvailability(next);
  }

  function updateAttractionQuantity(nextQty: number) {
    const clamped = String(Math.max(1, Math.min(1000, nextQty)));
    const next = { ...choice, quantity: clamped };
    setChoice(next);
    setSelected(null);
    setReview(false);
    setError("");
    setNotice("");
    if (next.startDate) {
      runAutoAvailability(next);
    }
  }

  function selectRestaurantSlot(slot: string) {
    const nextEnd = addMinutesToTime(slot, 60);
    setChoice((prev) => ({ ...prev, startTime: slot, endTime: nextEnd }));
    setSelected(null);
    setOptions(null);
    setChecked(null);
    setReview(false);
    setError("");
    setNotice("");
  }

  async function checkAvailability(e?: FormEvent) {
    e?.preventDefault();
    if (sending.current || attempt) return;
    autoAbortRef.current?.abort();
    if (!choice.startDate || choice.startDate < todayVN()) {
      return showError("Chọn ngày sử dụng từ hôm nay theo giờ Việt Nam.");
    }
    if (service === "hotels") {
      const nights = (Date.parse(choice.endDate) - Date.parse(choice.startDate)) / 86400000;
      if (!Number.isInteger(nights) || nights < 1 || nights > 31) {
        return showError("Ngày trả phòng phải sau ngày nhận phòng, tối đa 31 đêm.");
      }
    }
    if (service === "restaurants" && choice.endTime <= choice.startTime) {
      return showError("Giờ kết thúc phải sau giờ bắt đầu; chưa hỗ trợ qua nửa đêm.");
    }
    const query: Record<string, string> =
      service === "hotels"
        ? {
          checkIn: choice.startDate,
          checkOut: choice.endDate,
          quantity: choice.quantity,
          adults: choice.adults,
          children: choice.children,
        }
        : service === "restaurants"
          ? {
            date: choice.startDate,
            startTime: choice.startTime,
            endTime: choice.endTime,
            guestCount: choice.guestCount,
          }
          : { date: choice.startDate, quantity: choice.quantity };
    sending.current = true;
    setBusy(true);
    setError("");
    setOptions(null);
    setSelected(null);
    setReview(false);
    try {
      const result = await api<Option[]>(
        `/api/${service}/${id}/availability?${new URLSearchParams(query)}`,
      );
      setOptions(result);
      setChecked({ ...choice });
    } catch (err) {
      showError(messageOf(err));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  async function book() {
    if (sending.current || !selected || !checked) return;
    if (!user) {
      auth.current?.showModal();
      return;
    }
    if (attempt && attempt.userId !== user.id) {
      return showError(
        "Yêu cầu trước thuộc tài khoản khác. Đăng nhập lại tài khoản đã gửi yêu cầu để kiểm tra đơn hoặc thử lại.",
      );
    }
    const common = { placeId: id, expectedQuote: selected.quoteToken };
    const item =
      service === "hotels"
        ? {
          ...common,
          serviceType: "HOTEL",
          roomTypeId: selected.roomTypeId,
          checkIn: checked.startDate,
          checkOut: checked.endDate,
          quantity: Number(checked.quantity),
          adults: Number(checked.adults),
          children: Number(checked.children),
        }
        : service === "restaurants"
          ? {
            ...common,
            serviceType: "RESTAURANT",
            tableId: selected.table?.id,
            date: checked.startDate,
            startTime: checked.startTime,
            endTime: checked.endTime,
            guestCount: Number(checked.guestCount),
          }
          : {
            ...common,
            serviceType: "ATTRACTION",
            ticketTypeId: selected.ticketType?.id,
            date: checked.startDate,
            quantity: Number(checked.quantity),
          };
    const expectedTotal =
      service === "restaurants"
        ? "0"
        : selected.totalAmount && selected.discountPercent !== 5
          ? applyMemberDiscountDecimalString(selected.totalAmount, true)
          : selected.totalAmount;
    const request =
      attempt ?? {
        userId: user.id,
        key: crypto.randomUUID(),
        body: JSON.stringify({ ...contactValue, expectedTotal, items: [item] }),
      };
    setAttempt(request);
    sending.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const booking = await api<{ id: number }>("/api/bookings", {
        method: "POST",
        headers: { "Idempotency-Key": request.key },
        body: request.body,
      });
      setReview(false);
      setAttempt(null);
      setNotice(`Đã tạo đơn đặt #${booking.id}.`);
      window.dispatchEvent(
        new CustomEvent("tripmate:open-account", {
          detail: { mode: "bookings", bookingId: booking.id },
        }),
      );
    } catch (err) {
      if (err instanceof RequestError && err.status < 500) {
        if (![401, 403, 429].includes(err.status)) setAttempt(null);
        if (err.status === 401) {
          setUser(null);
          auth.current?.showModal();
        }
        if (err.status === 409) {
          setReview(false);
          setSelected(null);
          setOptions(null);
          setChecked(null);
          setNotice(
            err.code === "PRICE_CHANGED"
              ? "Giá đã thay đổi. Kiểm tra còn chỗ lại, xem giá mới và xác nhận lại trước khi đặt."
              : "Khả dụng đã thay đổi. Vui lòng kiểm tra và chọn lại dịch vụ.",
          );
        }
      }
      showError(messageOf(err));
    } finally {
      sending.current = false;
      setBusy(false);
    }
  }

  const roomTypeById = useMemo(() => {
    const map = new Map<number, RoomTypeMeta>();
    for (const r of place?.hotel_details?.room_types ?? []) {
      map.set(r.id, r);
    }
    return map;
  }, [place?.hotel_details?.room_types]);

  const total = selected
    ? service === "restaurants"
      ? "0"
      : selected.totalAmount && user && selected.discountPercent !== 5
        ? applyMemberDiscountDecimalString(selected.totalAmount, true)
        : selected.totalAmount
    : null;

  const originalTotal =
    selected && service !== "restaurants"
      ? selected.originalTotalAmount ?? selected.totalAmount ?? null
      : null;

  const categoryBadge = useMemo(() => {
    if (!place) return labels[service];
    if (service === "hotels") {
      return place.hotel_details?.star_rating
        ? `Khách sạn · ${place.hotel_details.star_rating} sao`
        : "Khách sạn & Lưu trú";
    }
    if (service === "restaurants") {
      return place.restaurant_details?.cuisine_text || "Ẩm thực & Nhà hàng";
    }
    return (
      place.attraction_details?.attraction_categories?.name ||
      "Điểm tham quan & Trải nghiệm"
    );
  }, [place, service]);

  const galleryHighlights = useMemo(() => {
    if (!place) return [];
    const items: string[] = [];
    if (service === "hotels") {
      const ci = formatUtcTime(place.hotel_details?.check_in_time);
      const co = formatUtcTime(place.hotel_details?.check_out_time);
      if (ci || co) {
        items.push(`Nhận phòng từ ${ci ?? "14:00"} · Trả trước ${co ?? "12:00"}`);
      }
      if (place.hotel_details?.star_rating) {
        items.push(`Khách sạn tiêu chuẩn ${place.hotel_details.star_rating} sao`);
      }
    } else if (service === "restaurants") {
      items.push("Giữ bàn miễn phí, không thu tiền cọc");
      if (place.opening_hours) items.push(`Giờ mở cửa ${place.opening_hours}`);
    } else {
      items.push("Miễn phí hủy trước 00:00 ngày tham quan");
      if (place.opening_hours) items.push(`Giờ mở cửa ${place.opening_hours}`);
    }
    for (const a of place.place_amenities ?? []) {
      if (items.length >= 5) break;
      items.push(a.amenities.name);
    }
    return items;
  }, [place, service]);

  const galleryPriceHint = useMemo(() => {
    if (!place) return null;
    if (service === "restaurants") {
      return { label: "Giữ bàn trước", value: "Miễn phí 0đ" };
    }
    if (service === "attractions") {
      const prices = ticketCatalog
        .map((t) => Number(t.price))
        .filter((n) => Number.isFinite(n) && n >= 0);
      if (prices.length > 0) {
        return { label: "Từ", value: money(String(Math.min(...prices)), "VND") };
      }
      if (place.attraction_details?.ticket_price != null) {
        return {
          label: "Từ",
          value: money(
            String(place.attraction_details.ticket_price),
            place.attraction_details.currency ?? "VND",
          ),
        };
      }
      return null;
    }
    const liveNightlyPrices = (options ?? [])
      .filter((o) => o.available)
      .flatMap((o) =>
        o.nights && o.nights.length > 0
          ? o.nights.map((n) => Number(n.price))
          : o.totalAmount != null
            ? [Number(o.totalAmount)]
            : [],
      )
      .filter((n) => Number.isFinite(n) && n > 0);
    if (liveNightlyPrices.length > 0) {
      return { label: "Từ", value: money(String(Math.min(...liveNightlyPrices)), "VND") };
    }
    const refPrices = (place.hotel_details?.room_types ?? [])
      .map((r) => (r.reference_price != null ? Number(r.reference_price) : NaN))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (refPrices.length > 0) {
      return { label: "Từ", value: money(String(Math.min(...refPrices)), "VND") };
    }
    return null;
  }, [place, service, ticketCatalog, options]);

  const galleryImages = useMemo<GalleryPhoto[]>(() => {
    if (!place) return [];
    if (service !== "hotels") {
      return place.place_images;
    }
    const roomByImageKey = new Map<string, { room: RoomTypeMeta; preferredUrl: string }>();
    for (const room of place.hotel_details?.room_types ?? []) {
      for (const img of room.room_images ?? []) {
        const key = normalizeGalleryImageKey(img.url);
        if (key && !roomByImageKey.has(key)) {
          roomByImageKey.set(key, { room, preferredUrl: img.url });
        }
      }
    }
    const liveOptionByRoomId = new Map<number, Option>();
    for (const o of options ?? []) {
      if (o.roomTypeId != null) {
        liveOptionByRoomId.set(o.roomTypeId, o);
      }
    }
    const metaForRoom = (room: RoomTypeMeta) => {
      const specs = [
        room.area_m2 != null ? `${Number(room.area_m2)} m²` : null,
        room.bed_type,
        room.view,
      ]
        .filter(Boolean)
        .join(" · ");
      const liveOpt = liveOptionByRoomId.get(room.id);
      let priceHint: { label: string; value: string } | null = null;
      if (liveOpt?.available && liveOpt.totalAmount != null) {
        if (liveOpt.nights && liveOpt.nights.length > 0) {
          const firstNight = liveOpt.nights[0].price;
          const uniformRate = liveOpt.nights.every((n) => n.price === firstNight);
          priceHint = uniformRate
            ? { label: "Mỗi đêm", value: money(firstNight, liveOpt.currency ?? "VND") }
            : {
              label: `${liveOpt.nights.length} đêm`,
              value: money(liveOpt.totalAmount, liveOpt.currency ?? "VND"),
            };
        } else {
          priceHint = {
            label: "Tổng cộng",
            value: money(liveOpt.totalAmount, liveOpt.currency ?? "VND"),
          };
        }
      } else if (room.reference_price != null) {
        priceHint = {
          label: "Mỗi đêm",
          value: money(String(room.reference_price), room.currency ?? "VND"),
        };
      }
      return {
        contextLabel: room.name,
        contextSpecs: specs || undefined,
        priceHint,
        targetElementId: `room-row-${room.id}`,
        ctaLabel: liveOpt?.available ? "Chọn phòng" : "Xem phòng",
      };
    };

    const seenKeys = new Set<string>();
    const enriched: GalleryPhoto[] = place.place_images.map((img) => {
      const key = normalizeGalleryImageKey(img.url);
      if (key) seenKeys.add(key);
      const matched = key ? roomByImageKey.get(key) : undefined;
      return matched
        ? { ...img, url: matched.preferredUrl || img.url, ...metaForRoom(matched.room) }
        : img;
    });

    for (const room of place.hotel_details?.room_types ?? []) {
      for (const ri of room.room_images ?? []) {
        const key = normalizeGalleryImageKey(ri.url);
        if (key && seenKeys.has(key)) continue;
        if (key) seenKeys.add(key);
        enriched.push({
          id: -100000 - ri.id,
          url: ri.url,
          ...metaForRoom(room),
        });
      }
    }
    return enriched;
  }, [place, service, options]);

  function jumpToBooking(targetElementId?: string) {
    if (targetElementId) {
      const targetEl = document.getElementById(targetElementId);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }
    availabilitySection.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  const checkInStr = formatUtcTime(place?.hotel_details?.check_in_time);
  const checkOutStr = formatUtcTime(place?.hotel_details?.check_out_time);
  const safeWebsite = safeHttpUrl(place?.website);
  const amenitiesList = place?.place_amenities ?? [];
  const visibleAmenities = amenitiesExpanded ? amenitiesList : amenitiesList.slice(0, 12);
  const descText = place?.description?.trim() ?? "";
  const isLongDesc = descText.length > 320;
  const visibleDesc =
    isLongDesc && !descExpanded ? `${descText.slice(0, 320).trimEnd()}…` : descText;

  const isFavorited = favoriteSync?.isFavorited ?? engagementSummary?.isFavorited ?? false;
  const favoriteCount = favoriteSync?.favoriteCount ?? engagementSummary?.favoriteCount ?? 0;
  const reviewCount = engagementSummary?.totalReviews ?? 0;

  const quickDates = useMemo(
    () => [
      { label: "Hôm nay", value: today },
      { label: "Ngày mai", value: addDaysVN(today, 1) },
      { label: "Ngày kia", value: addDaysVN(today, 2) },
    ],
    [today],
  );

  // Show 2-column checkout split ONLY when an option is selected OR for Restaurant F&B summary
  const hasCheckoutColumn = Boolean(selected && checked);
  const showRestaurantTwoCol = service === "restaurants" || hasCheckoutColumn;

  const signatureDishes = useMemo(() => {
    const avg = place?.restaurant_details?.average_cost_per_person;
    const avgNote =
      avg != null
        ? `Tham khảo ~${money(String(avg), place?.restaurant_details?.currency ?? "VND")}/người`
        : "Theo thực đơn tại quán";
    const cuisine = place?.restaurant_details?.cuisine_text ?? "Ẩm thực địa phương";
    return [
      {
        title: "Món đặc trưng bản địa",
        sub: cuisine,
        priceNote: avgNote,
        image: "/images/demo/restaurant-1.svg",
      },
      {
        title: "Món khai vị & gỏi tươi",
        sub: "Phù hợp chia sẻ theo nhóm",
        priceNote: "Gọi món tại nhà hàng",
        image: "/images/demo/restaurant-2.svg",
      },
      {
        title: "Món chính chế biến nóng",
        sub: "Phục vụ theo khung giờ nhận bàn",
        priceNote: "Không cần đặt cọc trước",
        image: "/images/demo/restaurant-3.svg",
      },
      {
        title: "Đồ uống & tráng miệng",
        sub: "Trà, cà phê & món ngọt",
        priceNote: "Thanh toán trực tiếp tại quán",
        image: "/images/demo/restaurant-4.svg",
      },
    ];
  }, [place?.restaurant_details?.average_cost_per_person, place?.restaurant_details?.cuisine_text, place?.restaurant_details?.currency]);

  const attractionNightsPolicy =
    "Miễn phí hủy trước 00:00 ngày tham quan (giờ Việt Nam)";

  return (
    <main id="main-content" className="container booking-page bento-detail-page" data-ui>
      <nav className="bento-topbar" aria-label="Điều hướng dịch vụ">
        <div className="bento-breadcrumbs">
          <Link className="text-link" href={`/?service=${service}&submitted=1#catalog`}>
            <Icon name="previous" size={16} />
            <span>{labels[service]}</span>
          </Link>
          {place?.destinations?.name ? (
            <>
              <span className="bento-crumb-sep" aria-hidden="true">/</span>
              <Link
                className="text-link"
                href={`/?service=${service}&region=${encodeURIComponent(place.destinations.name)}&submitted=1#catalog`}
              >
                {place.destinations.name}
              </Link>
            </>
          ) : null}
        </div>
        <button
          type="button"
          className="text-link bento-orders-link"
          onClick={() =>
            window.dispatchEvent(
              new CustomEvent("tripmate:open-account", {
                detail: { mode: "bookings" },
              }),
            )
          }
        >
          <Icon name="booking" size={16} />
          <span>Đơn của tôi</span>
        </button>
      </nav>

      {!place ? (
        placeState.error ? (
          <section className="booking-card">
            <h1>{placeState.status === 404 ? "Không tìm thấy dịch vụ" : "Chi tiết dịch vụ"}</h1>
            <p role="alert">{placeState.error}</p>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setPlaceState({});
                setRetry((v) => v + 1);
              }}
            >
              Thử lại
            </button>
          </section>
        ) : (
          <ServiceLoadingSkeleton />
        )
      ) : (
        <>
          {/* Above-the-Fold Identity Header */}
          <header className="bento-header-card">
            <div className="bento-header-main">
              <div className="bento-header-badges">
                <span className="bento-pill is-primary">
                  <Icon
                    name={
                      service === "hotels"
                        ? "hotel"
                        : service === "restaurants"
                          ? "restaurant"
                          : "explore"
                    }
                    size={16}
                  />
                  <span>{categoryBadge}</span>
                </span>
                {place.destinations?.name ? (
                  <span className="bento-pill">
                    <Icon name="place" size={16} />
                    <span>{place.destinations.name}</span>
                  </span>
                ) : null}
                {service !== "restaurants" ? (
                  <span className={`bento-pill ${user ? "is-member-active" : "is-member-hint"}`}>
                    <Icon name="verified" size={16} />
                    <span>
                      {user ? "Đã mở khóa giảm 5% thành viên" : "Thành viên TripMate giảm 5%"}
                    </span>
                  </span>
                ) : (
                  <span className="bento-pill is-member-active">
                    <Icon name="shield" size={16} />
                    <span>Đặt bàn miễn phí · Không thu cọc</span>
                  </span>
                )}
              </div>

              <h1>{place.name}</h1>

              <div className="bento-header-address-row">
                <p className="bento-header-address">
                  <Icon name="place" size={18} />
                  <span>{place.address_full ?? "Địa chỉ đang cập nhật"}</span>
                </p>
                <a href="#service-location-title" className="text-link bento-address-map-link">
                  <Icon name="map" size={16} />
                  <span>Xem bản đồ</span>
                </a>
              </div>
            </div>

            <div className="bento-header-side">
              <a href="#service-reviews-title" className="bento-rating-chip">
                <Icon name="star" size={18} className="bento-rating-star" />
                {engagementSummary &&
                  engagementSummary.totalReviews > 0 &&
                  engagementSummary.averageRating != null ? (
                  <span>
                    <strong>{engagementSummary.averageRating.toFixed(1)}</strong> / 5 ·{" "}
                    {engagementSummary.totalReviews} đánh giá
                  </span>
                ) : (
                  <span>Chưa có đánh giá</span>
                )}
              </a>

              <div className="bento-header-actions">
                <button
                  type="button"
                  className={`button ${isFavorited ? "primary" : "secondary"} bento-header-fav`}
                  disabled={favBusy}
                  aria-pressed={isFavorited}
                  onClick={handleHeaderFavoriteToggle}
                >
                  <Icon name="favorite" size={18} />
                  <span>
                    {isFavorited ? "Đã lưu" : "Yêu thích"}
                    {favoriteCount > 0 ? ` (${favoriteCount})` : ""}
                  </span>
                </button>
                <button
                  type="button"
                  className="button primary bento-header-book-btn"
                  onClick={() => jumpToBooking()}
                >
                  <Icon name="booking" size={18} />
                  <span>
                    {service === "restaurants"
                      ? "Đặt bàn ngay"
                      : service === "attractions"
                        ? "Chọn vé ngay"
                        : "Chọn phòng"}
                  </span>
                </button>
              </div>
            </div>
          </header>

          {/* Unified 5-tile Bento Media Gallery across all 3 service types */}
          <BentoGallery
            galleryRef={galleryRef}
            images={galleryImages}
            service={service}
            name={place.name}
            categoryLabel={categoryBadge}
            destinationName={place.destinations?.name}
            highlights={galleryHighlights}
            priceHint={galleryPriceHint}
            ctaLabel={
              service === "restaurants"
                ? "Đặt bàn ngay"
                : service === "attractions"
                  ? "Chọn vé ngay"
                  : "Chọn phòng"
            }
            onBookAction={jumpToBooking}
          />

          {/* Sticky Anchor Tabs */}
          <nav className="bento-sticky-tabs" aria-label="Điều hướng nhanh nội dung trang">
            <a
              href="#service-overview"
              className={activeAnchor === "service-overview" ? "is-active" : ""}
              onClick={() => setActiveAnchor("service-overview")}
            >
              Tổng quan
            </a>
            <a
              href="#service-availability-title"
              className={activeAnchor === "service-availability-title" ? "is-active" : ""}
              onClick={() => setActiveAnchor("service-availability-title")}
            >
              {service === "hotels"
                ? "Phòng & Giá"
                : service === "restaurants"
                  ? "Đặt bàn"
                  : "Vé tham quan"}
            </a>
            <a
              href="#service-highlights-amenities"
              className={activeAnchor === "service-highlights-amenities" ? "is-active" : ""}
              onClick={() => setActiveAnchor("service-highlights-amenities")}
            >
              Điểm nổi bật &amp; Tiện ích
            </a>
            <a
              href="#service-location-title"
              className={activeAnchor === "service-location-title" ? "is-active" : ""}
              onClick={() => setActiveAnchor("service-location-title")}
            >
              Vị trí &amp; Bản đồ
            </a>
            <a
              href="#service-reviews-title"
              className={activeAnchor === "service-reviews-title" ? "is-active" : ""}
              onClick={() => setActiveAnchor("service-reviews-title")}
            >
              Đánh giá ({reviewCount})
            </a>
          </nav>

          {/* Merged Overview (2/3 Left) + Mini-Map Card (1/3 Right) */}
          <section
            id="service-overview"
            className="bento-overview-split"
            aria-label="Tổng quan và bản đồ thu nhỏ"
          >
            <article className="booking-card bento-overview-unified">
              <div className="bento-tile-head">
                <h2>Tổng quan &amp; Điểm nổi bật</h2>
              </div>

              {descText ? (
                <div className="bento-about-block">
                  <p className="bento-about-text">{visibleDesc}</p>
                  {isLongDesc ? (
                    <button
                      type="button"
                      className="text-link bento-expand-btn"
                      aria-expanded={descExpanded}
                      onClick={() => setDescExpanded((v) => !v)}
                    >
                      {descExpanded ? "Thu gọn mô tả" : "Đọc thêm mô tả"}
                    </button>
                  ) : null}
                </div>
              ) : (
                <p className="booking-meta">
                  {place.name} tại {place.destinations?.name ?? place.address_full ?? "Việt Nam"}.
                  Kiểm tra tình trạng phục vụ theo ngày bên dưới để đặt chỗ trực tiếp trên TripMate.
                </p>
              )}

              {/* Compact Visual Icon Facts Grid */}
              <div className="overview-icon-facts">
                {place.opening_hours ? (
                  <div className="overview-fact-pill">
                    <Icon name="time" size={18} />
                    <div>
                      <span>Giờ hoạt động</span>
                      <strong>
                        {place.opening_hours}
                        {place.opening_hours_is_demo ? "" : ""}
                      </strong>
                    </div>
                  </div>
                ) : null}

                {service === "hotels" && (checkInStr || checkOutStr) ? (
                  <div className="overview-fact-pill">
                    <Icon name="date" size={18} />
                    <div>
                      <span>Nhận / Trả phòng</span>
                      <strong>
                        Từ {checkInStr ?? "14:00"} · Trước {checkOutStr ?? "12:00"}
                      </strong>
                    </div>
                  </div>
                ) : null}

                {service === "hotels" && place.hotel_details?.total_room_count != null ? (
                  <div className="overview-fact-pill">
                    <Icon name="hotel" size={18} />
                    <div>
                      <span>Quy mô cơ sở</span>
                      <strong>
                        {place.hotel_details.total_room_count} phòng
                        {place.hotel_details.floor_count != null
                          ? ` · ${place.hotel_details.floor_count} tầng`
                          : ""}
                      </strong>
                    </div>
                  </div>
                ) : null}

                {service === "restaurants" && place.restaurant_details?.cuisine_text ? (
                  <div className="overview-fact-pill">
                    <Icon name="restaurant" size={18} />
                    <div>
                      <span>Phong cách ẩm thực</span>
                      <strong>{place.restaurant_details.cuisine_text}</strong>
                    </div>
                  </div>
                ) : null}

                {service === "restaurants" &&
                  place.restaurant_details?.average_cost_per_person != null ? (
                  <div className="overview-fact-pill">
                    <Icon name="budget" size={18} />
                    <div>
                      <span>Chi phí tham khảo</span>
                      <strong>
                        {money(
                          String(place.restaurant_details.average_cost_per_person),
                          place.restaurant_details.currency ?? "VND",
                        )}{" "}
                        / người
                      </strong>
                    </div>
                  </div>
                ) : null}

                {service === "attractions" &&
                  place.attraction_details?.attraction_categories?.name ? (
                  <div className="overview-fact-pill">
                    <Icon name="explore" size={18} />
                    <div>
                      <span>Loại hình tham quan</span>
                      <strong>{place.attraction_details.attraction_categories.name}</strong>
                    </div>
                  </div>
                ) : null}

                {service === "attractions" && place.attraction_details?.ticket_price != null ? (
                  <div className="overview-fact-pill">
                    <Icon name="booking" size={18} />
                    <div>
                      <span>Giá vé tham khảo</span>
                      <strong>
                        {money(
                          String(place.attraction_details.ticket_price),
                          place.attraction_details.currency ?? "VND",
                        )}
                      </strong>
                    </div>
                  </div>
                ) : null}
              </div>

              {/* Amenities & Contacts unified under #service-highlights-amenities */}
              {amenitiesList.length > 0 ||
                (place.place_contacts?.length ?? 0) > 0 ||
                safeWebsite ? (
                <div id="service-highlights-amenities" className="overview-amenities-block">
                  <h3>Điểm nổi bật, Tiện ích &amp; Liên hệ</h3>
                  {amenitiesList.length > 0 ? (
                    <div className="bento-amenities-wrap">
                      <ul className="bento-amenities-chips">
                        {visibleAmenities.map((a, index) => (
                          <li key={`${a.amenities.name}-${index}`}>
                            <Icon name="done" size={16} />
                            <span>{a.amenities.name}</span>
                          </li>
                        ))}
                      </ul>
                      {amenitiesList.length > 12 ? (
                        <button
                          type="button"
                          className="text-link bento-expand-btn"
                          aria-expanded={amenitiesExpanded}
                          onClick={() => setAmenitiesExpanded((v) => !v)}
                        >
                          {amenitiesExpanded
                            ? "Thu gọn tiện ích"
                            : `Xem thêm ${amenitiesList.length - 12} tiện ích`}
                        </button>
                      ) : null}
                    </div>
                  ) : null}

                  {(place.place_contacts?.length ?? 0) > 0 || safeWebsite ? (
                    <ul className="bento-contact-list overview-contacts-inline">
                      {(place.place_contacts ?? []).map((c) => (
                        <li key={c.id}>
                          <Icon name="phone" size={16} />
                          <span>{c.display_value ?? c.value}</span>
                        </li>
                      ))}
                      {safeWebsite ? (
                        <li>
                          <Icon name="globe" size={16} />
                          <a
                            className="text-link"
                            href={safeWebsite}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            Trang web chính thức <Icon name="external" size={16} />
                          </a>
                        </li>
                      ) : null}
                    </ul>
                  ) : null}
                </div>
              ) : (
                <div id="service-highlights-amenities" className="overview-amenities-block">
                  <h3>Chính sách dịch vụ TripMate</h3>
                  <ul className="bento-amenities-chips">
                    <li>
                      <Icon name="shield" size={16} />
                      <span>Xác nhận tồn kho thời gian thực</span>
                    </li>
                    <li>
                      <Icon name="verified" size={16} />
                      <span>Minh bạch giá VND trước khi xác nhận</span>
                    </li>
                  </ul>
                </div>
              )}
            </article>

            <ServiceMiniMapCard
              name={place.name}
              address={place.address_full}
              destinationName={place.destinations?.name}
              latitude={place.latitude}
              longitude={place.longitude}
            />
          </section>

          {/* Restaurant Signature Dishes & Menu Highlights */}
          {service === "restaurants" ? (
            <section
              className="booking-card restaurant-menu-section"
              aria-labelledby="restaurant-menu-title"
            >
              <div className="bento-tile-head">
                <div>
                  <h2 id="restaurant-menu-title">Món ngon nổi bật &amp; Thực đơn gợi ý</h2>
                  <p className="booking-meta">
                    Gợi ý trải nghiệm ẩm thực theo phong cách{" "}
                    {place.restaurant_details?.cuisine_text ?? "nhà hàng"} · Đặt bàn miễn phí, gọi món và thanh toán trực tiếp tại quán.
                  </p>
                </div>
              </div>
              <div className="restaurant-menu-grid">
                {signatureDishes.map((dish) => (
                  <article key={dish.title} className="restaurant-dish-card">
                    <div className="restaurant-dish-img">
                      <Image
                        src={dish.image}
                        alt={dish.title}
                        fill
                        sizes="(max-width: 760px) 50vw, 240px"
                        unoptimized
                      />
                    </div>
                    <div className="restaurant-dish-body">
                      <h3>{dish.title}</h3>
                      <p>{dish.sub}</p>
                      <strong>{dish.priceNote}</strong>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          ) : null}

          {/* Specialized Conversion Workspace (No static 3-step empty filler box!) */}
          <div className={showRestaurantTwoCol ? "service-layout" : "service-layout-full"}>
            <div className="service-main">
              <section
                ref={availabilitySection}
                className="booking-card bento-booking-card"
                aria-labelledby="service-availability-title"
              >
                <div className="bento-section-head">
                  <div>
                    <h2 id="service-availability-title">
                      {service === "hotels"
                        ? "Chọn ngày & hạng phòng"
                        : service === "restaurants"
                          ? "Đặt bàn giữ chỗ"
                          : "Chọn ngày & loại vé tham quan"}
                    </h2>
                    <p className="booking-meta">
                      Ngày và giờ theo Việt Nam. Kết quả kiểm tra phản ánh tồn thực tế tại thời điểm xem, chưa giữ chỗ.
                    </p>
                  </div>
                </div>

                {/* =========================================================
                    1. HOTELS: Horizontal 1-Row Filter Bar + Full-Width Room Matrix
                   ========================================================= */}
                {service === "hotels" ? (
                  <>
                    <form className="hotel-filter-bar" onSubmit={checkAvailability}>
                      <fieldset disabled={busy || !!attempt} className="hotel-filter-fields">
                        <legend className="sr-only">Tìm phòng và giá khách sạn</legend>
                        <label>
                          <span>Ngày nhận phòng</span>
                          <input
                            name="startDate"
                            type="date"
                            required
                            min={todayVN()}
                            value={choice.startDate}
                            onChange={(e) => change("startDate", e.target.value)}
                          />
                        </label>
                        <label>
                          <span>Ngày trả phòng</span>
                          <input
                            name="endDate"
                            type="date"
                            required
                            min={choice.startDate || todayVN()}
                            value={choice.endDate}
                            onChange={(e) => change("endDate", e.target.value)}
                          />
                        </label>
                        <label>
                          <span>Số phòng</span>
                          <input
                            name="quantity"
                            type="number"
                            min="1"
                            max="100"
                            required
                            value={choice.quantity}
                            onChange={(e) => change("quantity", e.target.value)}
                          />
                        </label>
                        <label>
                          <span>Người lớn</span>
                          <input
                            name="adults"
                            type="number"
                            min="1"
                            max="1000"
                            required
                            value={choice.adults}
                            onChange={(e) => change("adults", e.target.value)}
                          />
                        </label>
                        <label>
                          <span>Trẻ em</span>
                          <input
                            name="children"
                            type="number"
                            min="0"
                            max="1000"
                            required
                            value={choice.children}
                            onChange={(e) => change("children", e.target.value)}
                          />
                        </label>
                      </fieldset>
                      <button
                        type="submit"
                        className="button primary hotel-filter-submit"
                        disabled={busy || !!attempt}
                      >
                        {busy && !attempt ? "Đang kiểm tra…" : "Kiểm tra còn chỗ"}
                      </button>
                    </form>
                    <p className="booking-meta">
                      Giá tính theo từng đêm và số phòng; không tính ngày trả phòng. Sức chứa người lớn/trẻ em theo cấu hình từng phòng, chưa áp dụng chính sách tuổi.
                    </p>
                  </>
                ) : null}

                {/* =========================================================
                    2. ATTRACTIONS: Quick Facts Bar + Date Pills + Ticket Rows
                   ========================================================= */}
                {service === "attractions" ? (
                  <>
                    <div className="attraction-quick-facts" aria-label="Thông tin nhanh điểm tham quan">
                      <div className="quick-fact-card">
                        <Icon name="time" size={18} />
                        <div>
                          <span>Thời lượng gợi ý</span>
                          <strong>1 – 2 giờ tham quan</strong>
                        </div>
                      </div>
                      <div className="quick-fact-card">
                        <Icon name="date" size={18} />
                        <div>
                          <span>Giờ mở cửa</span>
                          <strong>{place.opening_hours ?? "Theo lịch điểm đến"}</strong>
                        </div>
                      </div>
                      <div className="quick-fact-card">
                        <Icon name="qr" size={18} />
                        <div>
                          <span>Xác nhận tức thì</span>
                          <strong>Vé điện tử / Mã đơn</strong>
                        </div>
                      </div>
                      <div className="quick-fact-card">
                        <Icon name="shield" size={18} />
                        <div>
                          <span>Chính sách hủy</span>
                          <strong>Miễn phí trước 00:00 ngày đi</strong>
                        </div>
                      </div>
                    </div>

                    <form className="attraction-filter-bar" onSubmit={checkAvailability}>
                      <div className="date-pills-group" role="group" aria-label="Chọn nhanh ngày tham quan">
                        {quickDates.map((d) => (
                          <button
                            key={d.value}
                            type="button"
                            disabled={busy || !!attempt}
                            className={`date-pill-btn ${choice.startDate === d.value ? "is-active" : ""}`}
                            aria-pressed={choice.startDate === d.value}
                            onClick={() => selectAttractionDate(d.value)}
                          >
                            <strong>{d.label}</strong>
                            <span>{day(d.value).slice(0, 5)}</span>
                          </button>
                        ))}
                      </div>
                      <fieldset disabled={busy || !!attempt} className="attraction-inline-fields">
                        <legend className="sr-only">Ngày tham quan và số vé</legend>
                        <label>
                          <span>Ngày sử dụng</span>
                          <input
                            name="startDate"
                            type="date"
                            required
                            min={todayVN()}
                            value={choice.startDate}
                            onChange={(e) => selectAttractionDate(e.target.value)}
                          />
                        </label>
                        <label>
                          <span>Số vé</span>
                          <input
                            name="quantity"
                            type="number"
                            required
                            min="1"
                            max="1000"
                            value={choice.quantity}
                            onChange={(e) => change("quantity", e.target.value)}
                          />
                        </label>
                      </fieldset>
                      <button
                        type="submit"
                        className="button primary"
                        disabled={busy || !!attempt}
                      >
                        {busy && !attempt ? "Đang kiểm tra…" : "Kiểm tra còn chỗ"}
                      </button>
                    </form>
                  </>
                ) : null}

                {/* =========================================================
                    3. RESTAURANTS: F&B Time-Slot Picker (NO endTime input!)
                   ========================================================= */}
                {service === "restaurants" ? (
                  <>
                    <form className="fb-picker-form" onSubmit={checkAvailability}>
                      <fieldset disabled={busy || !!attempt} className="fb-top-fields">
                        <legend className="sr-only">Ngày dùng bữa và số khách</legend>
                        <div className="fb-date-col">
                          <label>
                            <span>Ngày dùng bữa</span>
                            <input
                              name="startDate"
                              type="date"
                              required
                              min={todayVN()}
                              value={choice.startDate}
                              onChange={(e) => change("startDate", e.target.value)}
                            />
                          </label>
                          <div className="date-pills-mini" role="group" aria-label="Chọn nhanh ngày dùng bữa">
                            {quickDates.map((d) => (
                              <button
                                key={d.value}
                                type="button"
                                className={`date-pill-mini ${choice.startDate === d.value ? "is-active" : ""}`}
                                onClick={() => change("startDate", d.value)}
                              >
                                {d.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        <label>
                          <span>Số khách</span>
                          <div className="fb-guest-stepper">
                            <button
                              type="button"
                              aria-label="Giảm số khách"
                              onClick={() =>
                                change(
                                  "guestCount",
                                  String(Math.max(1, Number(choice.guestCount || "1") - 1)),
                                )
                              }
                            >
                              <Icon name="minus" size={16} />
                            </button>
                            <input
                              name="guestCount"
                              type="number"
                              required
                              min="1"
                              max="1000"
                              value={choice.guestCount}
                              onChange={(e) => change("guestCount", e.target.value)}
                            />
                            <button
                              type="button"
                              aria-label="Tăng số khách"
                              onClick={() =>
                                change(
                                  "guestCount",
                                  String(Math.min(1000, Number(choice.guestCount || "1") + 1)),
                                )
                              }
                            >
                              <Icon name="plus" size={16} />
                            </button>
                          </div>
                        </label>
                      </fieldset>

                      <div className="fb-slots-group">
                        <div className="fb-slot-row">
                          <span className="fb-slot-label">Buổi trưa</span>
                          <div className="fb-slot-pills" role="group" aria-label="Khung giờ buổi trưa">
                            {lunchSlots.map((slot) => (
                              <button
                                key={slot}
                                type="button"
                                disabled={busy || !!attempt}
                                className={`time-slot-pill ${choice.startTime === slot ? "is-active" : ""}`}
                                aria-pressed={choice.startTime === slot}
                                onClick={() => selectRestaurantSlot(slot)}
                              >
                                {slot}
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="fb-slot-row">
                          <span className="fb-slot-label">Buổi tối</span>
                          <div className="fb-slot-pills" role="group" aria-label="Khung giờ buổi tối">
                            {dinnerSlots.map((slot) => (
                              <button
                                key={slot}
                                type="button"
                                disabled={busy || !!attempt}
                                className={`time-slot-pill ${choice.startTime === slot ? "is-active" : ""}`}
                                aria-pressed={choice.startTime === slot}
                                onClick={() => selectRestaurantSlot(slot)}
                              >
                                {slot}
                              </button>
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="fb-seating-row">
                        <span className="fb-slot-label">Khu vực ngồi ưu tiên (tùy chọn)</span>
                        <div className="fb-slot-pills" role="group" aria-label="Khu vực ngồi ưu tiên">
                          {seatingOptions.map((area) => (
                            <button
                              key={area}
                              type="button"
                              disabled={busy || !!attempt}
                              className={`time-slot-pill ${seatingArea === area ? "is-active" : ""}`}
                              aria-pressed={seatingArea === area}
                              onClick={() => setSeatingArea(area)}
                            >
                              {area}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="fb-submit-row">
                        <button
                          type="submit"
                          className="button primary"
                          disabled={busy || !!attempt}
                        >
                          {busy && !attempt ? "Đang kiểm tra…" : "Kiểm tra còn chỗ"}
                        </button>
                        <span className="booking-meta">
                          Giữ bàn miễn phí (0đ) · Khung giờ đến {choice.startTime}
                        </span>
                      </div>
                    </form>
                    <p className="booking-notice">
                      Đặt một bàn, chưa hỗ trợ ghép bàn. Không thu tiền giữ bàn hoặc tiền cọc; tiền ăn thanh toán riêng tại nhà hàng.
                    </p>
                  </>
                ) : null}

                {notice ? (
                  <p className="booking-notice" role="status">
                    {notice}
                  </p>
                ) : null}
                <p ref={alert} tabIndex={-1} className="booking-error" role="alert">
                  {error}
                </p>

                {/* =========================================================
                    HOTEL ROOM MATRIX (before checking dates -> catalog preview rows)
                   ========================================================= */}
                {!options &&
                  service === "hotels" &&
                  (place.hotel_details?.room_types?.length ?? 0) > 0 ? (
                  <div className="room-matrix-list">
                    {place.hotel_details!.room_types!.map((room) => (
                      <article
                        key={room.id}
                        id={`room-row-${room.id}`}
                        className="room-matrix-row is-preview"
                      >
                        <div className="room-matrix-left">
                          <RoomThumb
                            url={room.room_images?.[0]?.url}
                            alt={room.name}
                            onClick={
                              room.room_images?.[0]?.url
                                ? () => galleryRef.current?.openByUrl(room.room_images[0].url)
                                : undefined
                            }
                          />
                          <div className="room-matrix-specs">
                            <h3>{room.name}</h3>
                            {[
                              room.area_m2 != null ? `${Number(room.area_m2)} m²` : null,
                              room.bed_type,
                              room.view,
                            ].filter(Boolean).length > 0 ? (
                              <p className="room-spec-inline">
                                {[
                                  room.area_m2 != null ? `${Number(room.area_m2)} m²` : null,
                                  room.bed_type,
                                  room.view,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            ) : null}
                          </div>
                        </div>

                        <div className="room-matrix-right">
                          <div className="room-rate-plan-card">
                            <div className="room-rate-info">
                              <strong>Giá đặt trực tuyến TripMate</strong>
                              <p className="room-capacity-line">
                                <Icon name="members" size={16} />
                                <span>
                                  Tối đa {room.max_adults ?? "—"} người lớn ·{" "}
                                  {room.max_children ?? "—"} trẻ em / phòng
                                </span>
                              </p>
                              <p className="room-policy-green">
                                <Icon name="done" size={16} />
                                <span>Miễn phí hủy trước 00:00 ngày nhận phòng</span>
                              </p>
                            </div>
                            <div className="room-rate-price-col">
                              {room.reference_price != null ? (
                                <strong className="room-price-strong">
                                  {money(String(room.reference_price), room.currency ?? "VND")} / đêm
                                </strong>
                              ) : (
                                <span className="booking-meta">Kiểm tra ngày để xem giá</span>
                              )}
                              <span className="room-tax-note">
                                Chọn ngày nhận/trả phòng phía trên để kiểm tra giá &amp; phòng trống
                              </span>
                            </div>
                          </div>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : null}

                {/* =========================================================
                    ATTRACTIONS CATALOG PREVIEW (before availability finishes)
                   ========================================================= */}
                {!options &&
                  service === "attractions" &&
                  ticketCatalog.length > 0 ? (
                  <div className="ticket-packages-list" aria-busy="true">
                    {ticketCatalog.map((t) => (
                      <article key={t.id} className="ticket-package-row is-preview">
                        <div className="ticket-package-info">
                          <h3>{t.name}</h3>
                          {t.description ? <p className="booking-meta">{t.description}</p> : null}
                          <p className="room-policy-green">
                            <Icon name="shield" size={16} />
                            <span>{attractionNightsPolicy}</span>
                          </p>
                        </div>
                        <div className="ticket-package-pricing">
                          <strong>{money(t.price, t.currency)} / vé</strong>
                          <span className="booking-meta">Đang kiểm tra tồn vé…</span>
                        </div>
                      </article>
                    ))}
                  </div>
                ) : null}

                {/* =========================================================
                    LIVE AVAILABILITY RESULTS (.service-option preserved for E2E!)
                   ========================================================= */}
                {options ? (
                  <div className="service-options" aria-live="polite">
                    {options.length === 0 ? (
                      <p className="booking-notice">
                        {service === "restaurants"
                          ? "Chưa có bàn mở đặt cho lựa chọn này."
                          : "Chưa mở bán: chưa có loại phòng hoặc vé được cấu hình."}
                      </p>
                    ) : null}

                    {options.map((o) => {
                      const optId = optionId(o);
                      const isSelected = Boolean(selected && optionId(selected) === optId);
                      const roomMeta =
                        service === "hotels" && o.roomTypeId != null
                          ? roomTypeById.get(o.roomTypeId)
                          : undefined;
                      const showOriginalPrice =
                        o.available &&
                        o.discountPercent === 5 &&
                        o.originalTotalAmount &&
                        o.totalAmount &&
                        o.originalTotalAmount !== o.totalAmount;

                      // Hotels Room Matrix Row (30% Left / 70% Right)
                      if (service === "hotels") {
                        return (
                          <article
                            key={optId}
                            id={optId != null ? `room-row-${optId}` : undefined}
                            className={`service-option room-matrix-row ${isSelected ? "is-selected" : ""
                              } ${!o.available ? "is-unavailable" : ""}`}
                          >
                            <div className="room-matrix-left">
                              <RoomThumb
                                url={roomMeta?.room_images?.[0]?.url}
                                alt={optionName(o)}
                                onClick={
                                  roomMeta?.room_images?.[0]?.url
                                    ? () => galleryRef.current?.openByUrl(roomMeta.room_images[0].url)
                                    : undefined
                                }
                              />
                              <div className="room-matrix-specs">
                                <h3>{optionName(o)}</h3>
                                {[
                                  roomMeta?.area_m2 != null ? `${Number(roomMeta.area_m2)} m²` : null,
                                  roomMeta?.bed_type,
                                  roomMeta?.view,
                                ].filter(Boolean).length > 0 ? (
                                  <p className="room-spec-inline">
                                    {[
                                      roomMeta?.area_m2 != null
                                        ? `${Number(roomMeta.area_m2)} m²`
                                        : null,
                                      roomMeta?.bed_type,
                                      roomMeta?.view,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </p>
                                ) : null}
                              </div>
                            </div>

                            <div className="room-matrix-right">
                              <div className="room-rate-plan-card">
                                <div className="room-rate-info">
                                  <div className="bento-option-head">
                                    <strong>Gói đặt phòng trực tuyến</strong>
                                    {o.available ? (
                                      <span className="bento-avail-badge is-ok">
                                        {o.availableRooms != null
                                          ? `Còn ${o.availableRooms} phòng`
                                          : "Còn phòng"}
                                      </span>
                                    ) : (
                                      <span className="bento-avail-badge is-off">Không khả dụng</span>
                                    )}
                                  </div>
                                  <p className="room-capacity-line">
                                    <Icon name="members" size={16} />
                                    <span>
                                      Sức chứa mỗi phòng: {o.maxAdults ?? "chưa rõ"} người lớn ·{" "}
                                      {o.maxChildren ?? "chưa rõ"} trẻ em
                                    </span>
                                  </p>
                                  <p className={o.available ? "room-policy-green" : "booking-meta"}>
                                    <Icon name={o.available ? "done" : "info"} size={16} />
                                    <span>
                                      {o.available
                                        ? "Miễn phí hủy trước 00:00 ngày nhận phòng"
                                        : o.availableRooms == null
                                          ? "Chưa đủ tồn theo ngày"
                                          : "Kiểm tra lại số phòng hoặc ngày nhận/trả"}
                                    </span>
                                  </p>
                                </div>

                                <div className="room-rate-price-col">
                                  {showOriginalPrice ? (
                                    <span className="bento-price-old">
                                      {money(o.originalTotalAmount!)}
                                    </span>
                                  ) : null}
                                  <strong className={o.available ? "room-price-strong" : "room-price-unavail"}>
                                    {o.available
                                      ? o.totalAmount != null
                                        ? `${money(o.totalAmount)}${o.discountPercent === 5
                                          ? " (Đã giảm 5% thành viên)"
                                          : ""
                                        }`
                                        : "Chưa có giá"
                                      : reasonText[o.reason ?? ""] ??
                                      "Chưa mở bán hoặc không đủ chỗ theo ngày đã chọn."}
                                  </strong>
                                  {o.available ? (
                                    <span className="room-tax-note">
                                      Giá cấu hình cho toàn kỳ · Giữ tồn kho ngay khi đặt
                                    </span>
                                  ) : null}

                                  {o.available ? (
                                    <button
                                      type="button"
                                      className={`button ${isSelected ? "primary" : "secondary"}`}
                                      disabled={
                                        busy ||
                                        !!attempt ||
                                        !o.quoteToken ||
                                        o.totalAmount == null ||
                                        o.currency !== "VND"
                                      }
                                      onClick={() => {
                                        setSelected(o);
                                        setReview(false);
                                        setError("");
                                        setNotice("");
                                      }}
                                    >
                                      {isSelected ? "Đã chọn" : "Chọn lựa chọn này"}
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                          </article>
                        );
                      }

                      // Attractions Horizontal Ticket Package Row with direct [-] [qty] [+]
                      if (service === "attractions") {
                        const qtyNum = Math.max(1, Number(choice.quantity) || 1);
                        return (
                          <article
                            key={optId}
                            className={`service-option ticket-package-row ${isSelected ? "is-selected" : ""
                              } ${!o.available ? "is-unavailable" : ""}`}
                          >
                            <div className="ticket-package-info">
                              <div className="bento-option-head">
                                <h3>{optionName(o)}</h3>
                                {o.available ? (
                                  <span className="bento-avail-badge is-ok">
                                    {o.availableQuantity != null
                                      ? `Còn ${o.availableQuantity} vé`
                                      : "Còn vé"}
                                  </span>
                                ) : (
                                  <span className="bento-avail-badge is-off">Không khả dụng</span>
                                )}
                              </div>
                              {o.ticketType?.description ? (
                                <p className="booking-meta">{o.ticketType.description}</p>
                              ) : null}
                              <p className="booking-meta">
                                {o.ticketType ? `${money(o.ticketType.price)} / vé · ` : ""}
                                {o.availableQuantity == null
                                  ? "Chưa có tồn vé theo ngày"
                                  : `Còn ${o.availableQuantity} vé`}
                              </p>
                              <p className="room-policy-green">
                                <Icon name="shield" size={16} />
                                <span>{attractionNightsPolicy}</span>
                              </p>
                            </div>

                            <div className="ticket-package-controls">
                              <div className="ticket-package-pricing">
                                {showOriginalPrice ? (
                                  <span className="bento-price-old">
                                    {money(o.originalTotalAmount!)}
                                  </span>
                                ) : null}
                                <strong className={o.available ? "room-price-strong" : "room-price-unavail"}>
                                  {o.available
                                    ? o.totalAmount != null
                                      ? `${money(o.totalAmount)}${o.discountPercent === 5
                                        ? " (Đã giảm 5% thành viên)"
                                        : ""
                                      }`
                                      : "Chưa có giá"
                                    : reasonText[o.reason ?? ""] ??
                                    "Chưa mở bán hoặc không đủ vé theo ngày đã chọn."}
                                </strong>
                                {o.available ? (
                                  <button
                                    type="button"
                                    className={`button ${isSelected ? "primary" : "secondary"}`}
                                    disabled={
                                      busy ||
                                      !!attempt ||
                                      !o.quoteToken ||
                                      o.totalAmount == null ||
                                      o.currency !== "VND"
                                    }
                                    onClick={() => {
                                      setSelected(o);
                                      setReview(false);
                                      setError("");
                                      setNotice("");
                                    }}
                                  >
                                    {isSelected ? "Đã chọn" : "Chọn lựa chọn này"}
                                  </button>
                                ) : null}
                              </div>

                              {o.available ? (
                                <div className="ticket-qty-stepper" aria-label={`Số lượng cho ${optionName(o)}`}>
                                  <button
                                    type="button"
                                    disabled={busy || !!attempt || qtyNum <= 1}
                                    aria-label="Giảm số lượng vé"
                                    onClick={() => updateAttractionQuantity(qtyNum - 1)}
                                  >
                                    <Icon name="minus" size={16} />
                                  </button>
                                  <span>{qtyNum}</span>
                                  <button
                                    type="button"
                                    disabled={busy || !!attempt || qtyNum >= 1000}
                                    aria-label="Tăng số lượng vé"
                                    onClick={() => updateAttractionQuantity(qtyNum + 1)}
                                  >
                                    <Icon name="plus" size={16} />
                                  </button>
                                </div>
                              ) : null}
                            </div>
                          </article>
                        );
                      }

                      // Restaurants Table Option Card
                      return (
                        <article
                          key={optId}
                          className={`service-option ${isSelected ? "is-selected" : ""} ${!o.available ? "is-unavailable" : ""
                            }`}
                        >
                          <div className="bento-option-row">
                            <div className="bento-option-main">
                              <div className="bento-option-head">
                                <h3>{optionName(o)}</h3>
                                {o.available ? (
                                  <span className="bento-avail-badge is-ok">Còn chỗ</span>
                                ) : (
                                  <span className="bento-avail-badge is-off">Không khả dụng</span>
                                )}
                              </div>
                              {o.table ? (
                                <div className="bento-option-meta">
                                  <p>Tối đa {o.table.capacity} khách/bàn · Ưu tiên: {seatingArea}</p>
                                  {o.schedule ? (
                                    <p>
                                      Nhận đặt {clock(o.schedule.open_minute)}–
                                      {clock(o.schedule.close_minute)} · tối đa{" "}
                                      {o.schedule.max_duration} phút
                                    </p>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>

                            <div className="bento-option-side">
                              <div className="bento-option-price">
                                <strong>
                                  {o.available
                                    ? "Không trả trước"
                                    : reasonText[o.reason ?? ""] ??
                                    "Chưa mở bán hoặc không đủ chỗ theo khung giờ đã chọn."}
                                </strong>
                              </div>
                              {o.available ? (
                                <button
                                  type="button"
                                  className={`button ${isSelected ? "primary" : "secondary"}`}
                                  disabled={busy || !!attempt || !o.quoteToken}
                                  onClick={() => {
                                    setSelected(o);
                                    setReview(false);
                                    setError("");
                                    setNotice("");
                                  }}
                                >
                                  {isSelected ? "Đã chọn" : "Chọn lựa chọn này"}
                                </button>
                              ) : null}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                ) : null}
              </section>
            </div>

            {/* Right Column: Shown ONLY for Restaurant F&B Benefits (when unselected) OR active Booking Checkout! */}
            {showRestaurantTwoCol ? (
              selected && checked ? (
                <aside
                  className="booking-card service-summary bento-summary-card"
                  aria-labelledby="booking-summary-title"
                >
                  <div className="bento-summary-header">
                    <h2 ref={summaryHeading} tabIndex={-1} id="booking-summary-title">
                      Xác nhận thông tin đặt chỗ
                    </h2>
                    <button
                      type="button"
                      className="text-link bento-clear-selection"
                      disabled={busy || !!attempt}
                      onClick={() => {
                        setSelected(null);
                        setReview(false);
                      }}
                    >
                      Đổi lựa chọn
                    </button>
                  </div>

                  <div className="bento-summary-selection">
                    <h3>{optionName(selected)}</h3>
                    <p className="bento-summary-when">
                      <Icon name="date" size={16} />
                      <span>
                        {day(checked.startDate)}
                        {service === "hotels"
                          ? ` → ${day(checked.endDate)}`
                          : service === "restaurants"
                            ? ` · Đến lúc ${checked.startTime}`
                            : ""}
                      </span>
                    </p>
                    <p className="bento-summary-guests">
                      <Icon name="members" size={16} />
                      <span>
                        {service === "hotels"
                          ? `${checked.quantity} phòng · ${checked.adults} người lớn · ${checked.children} trẻ em`
                          : service === "restaurants"
                            ? `1 bàn · ${checked.guestCount} khách (${seatingArea})`
                            : `${checked.quantity} vé`}
                      </span>
                    </p>
                  </div>

                  {selected.nights ? (
                    <div className="booking-price-table">
                      <table>
                        <caption>Giá từng đêm cho {checked.quantity} phòng</caption>
                        <thead>
                          <tr>
                            <th>Đêm lưu trú</th>
                            <th>Giá/phòng</th>
                          </tr>
                        </thead>
                        <tbody>
                          {selected.nights.map((n) => (
                            <tr key={n.date}>
                              <td>{day(n.date)}</td>
                              <td>{money(n.price)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                      <p>
                        {selected.nights.length} đêm × {checked.quantity} phòng; tổng được tính từ giá từng đêm.
                      </p>
                    </div>
                  ) : null}

                  {user &&
                    service !== "restaurants" &&
                    originalTotal &&
                    total &&
                    originalTotal !== total ? (
                    <div className="bento-discount-line">
                      <span>Giá gốc trước ưu đãi</span>
                      <span className="bento-price-old">{money(originalTotal)}</span>
                    </div>
                  ) : null}

                  <div className="booking-total">
                    <span>
                      {service === "restaurants"
                        ? "Tiền trả trước"
                        : user
                          ? "Tổng tiền (đã giảm 5%)"
                          : "Tổng tiền"}
                    </span>
                    <strong>{total == null ? "Chưa có giá" : money(total)}</strong>
                  </div>

                  {service === "restaurants" ? (
                    <p className="booking-meta">Không bao gồm chi phí ăn uống.</p>
                  ) : null}

                  <div className="booking-policy">
                    <p>
                      Hủy toàn bộ đơn trước{" "}
                      {service === "restaurants" ? `giờ ${checked.startTime}` : "00:00"} ngày{" "}
                      {day(checked.startDate)} (giờ Việt Nam), khi đơn đang chờ xử lý hoặc đã xác nhận.
                    </p>
                    <p>
                      Đơn chờ xử lý giữ chỗ đến khi được hủy hoặc xử lý. Hệ thống hiện chưa tự hết hạn giữ chỗ. Đặt thành công chưa có nghĩa đã thanh toán.
                    </p>
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setContact({ ...contactValue });
                      setReview(true);
                      setError("");
                      requestAnimationFrame(() => confirmHeading.current?.focus());
                    }}
                  >
                    <fieldset
                      className="booking-fields contact-fields"
                      disabled={busy || !!attempt || review}
                    >
                      <legend>Thông tin liên hệ</legend>
                      <label>
                        Họ và tên
                        <input
                          name="contactName"
                          required
                          maxLength={120}
                          autoComplete="name"
                          value={contactValue.contactName}
                          onChange={(e) =>
                            setContact({ ...contactValue, contactName: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Email
                        <input
                          name="contactEmail"
                          type="email"
                          required
                          maxLength={254}
                          autoComplete="email"
                          value={contactValue.contactEmail}
                          onChange={(e) =>
                            setContact({ ...contactValue, contactEmail: e.target.value })
                          }
                        />
                      </label>
                      <label>
                        Số điện thoại
                        <input
                          name="contactPhone"
                          type="tel"
                          required
                          pattern="[+]?[0-9 \(\)\-]{6,30}"
                          maxLength={30}
                          autoComplete="tel"
                          value={contactValue.contactPhone}
                          onChange={(e) =>
                            setContact({ ...contactValue, contactPhone: e.target.value })
                          }
                        />
                      </label>
                    </fieldset>
                    {!review ? (
                      <button type="submit" className="button primary bento-summary-cta" disabled={busy}>
                        Kiểm tra thông tin
                      </button>
                    ) : null}
                  </form>

                  {review ? (
                    <section className="booking-review">
                      <h3 ref={confirmHeading} tabIndex={-1}>
                        Xác nhận đặt dịch vụ
                      </h3>
                      <p>
                        {contactValue.contactName} · {contactValue.contactEmail} ·{" "}
                        {contactValue.contactPhone}
                      </p>
                      <p>
                        Xác nhận lựa chọn, giá và điều kiện hủy ở trên. Server sẽ kiểm tra lại giá và còn chỗ trước khi tạo đơn.
                      </p>
                      {attempt && !busy ? (
                        <p role="status">
                          Chưa xác định kết quả yêu cầu. Thử lại dùng cùng mã yêu cầu để tránh tạo trùng; bạn cũng có thể kiểm tra{" "}
                          <button
                            type="button"
                            className="text-link"
                            onClick={() =>
                              window.dispatchEvent(
                                new CustomEvent("tripmate:open-account", {
                                  detail: { mode: "bookings" },
                                }),
                              )
                            }
                          >
                            đơn của tôi
                          </button>
                          .
                        </p>
                      ) : null}
                      <div className="booking-actions">
                        <button
                          type="button"
                          className="button primary"
                          disabled={busy}
                          onClick={book}
                        >
                          {busy
                            ? "Đang tạo đơn…"
                            : !user
                              ? "Đăng nhập để xác nhận"
                              : attempt
                                ? "Thử lại cùng yêu cầu"
                                : "Xác nhận đặt"}
                        </button>
                        <button
                          type="button"
                          className="button secondary"
                          disabled={busy || !!attempt}
                          onClick={() => setReview(false)}
                        >
                          Sửa liên hệ
                        </button>
                      </div>
                    </section>
                  ) : null}
                </aside>
              ) : (
                /* Restaurant-only F&B Reservation Summary Card (replaces generic static filler) */
                <aside className="booking-card fb-benefits-card" aria-label="Tóm tắt ưu đãi đặt bàn">
                  <h2>Ưu đãi giữ bàn trước</h2>
                  <div className="fb-benefits-preview">
                    <div>
                      <span>Ngày dự kiến</span>
                      <strong>{choice.startDate ? day(choice.startDate) : "Chưa chọn"}</strong>
                    </div>
                    <div>
                      <span>Giờ đến</span>
                      <strong>{choice.startTime}</strong>
                    </div>
                    <div>
                      <span>Số khách</span>
                      <strong>{choice.guestCount} khách</strong>
                    </div>
                    <div>
                      <span>Khu vực ngồi</span>
                      <strong>{seatingArea}</strong>
                    </div>
                  </div>
                  <ul className="fb-benefits-list">
                    <li>
                      <Icon name="done" size={16} />
                      <span>Miễn phí giữ bàn trước (0đ), không thu tiền cọc</span>
                    </li>
                    <li>
                      <Icon name="done" size={16} />
                      <span>Hủy hoặc đổi kế hoạch miễn phí trước giờ đến</span>
                    </li>
                    <li>
                      <Icon name="done" size={16} />
                      <span>Thanh toán món ăn trực tiếp tại nhà hàng</span>
                    </li>
                  </ul>
                  <button
                    type="button"
                    className="button primary bento-summary-cta"
                    disabled={busy || !!attempt}
                    onClick={() => checkAvailability()}
                  >
                    Giữ bàn ngay (Miễn phí đặt trước)
                  </button>
                </aside>
              )
            ) : null}
          </div>

          {/* Full-width Location & Nearby Places Card */}
          <ServiceLocationCard
            placeId={place.id}
            destinationId={place.destination_id}
            destinationName={place.destinations?.name}
            name={place.name}
            address={place.address_full}
            latitude={place.latitude}
            longitude={place.longitude}
          />

          {/* Full-width Social Proof Reviews & Collapsible Write Review */}
          <ServiceReviewsSection
            placeId={place.id}
            placeName={place.name}
            onRequireAuth={() => auth.current?.showModal()}
            favoriteSync={favoriteSync}
            onEngagementChange={handleEngagementChange}
          />
        </>
      )}

      <dialog
        ref={auth}
        className="tm-dialog auth-dialog"
        aria-label="Đăng nhập để đặt dịch vụ"
        onClick={(e) => {
          if (e.target === e.currentTarget) auth.current?.close();
        }}
      >
        <AuthEntry onClose={() => auth.current?.close()} />
      </dialog>
    </main>
  );
}
