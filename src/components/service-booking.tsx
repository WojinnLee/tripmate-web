"use client";

import Image from "next/image";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { api, clearApiCache, messageOf, peekApi, RequestError, todayVN } from "@/lib/client-api";
import { Icon } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";
import { bookingMoney } from "@/lib/booking-display";
import {
  applyMemberDiscountDecimalString,
  centsToDecimalString,
  decimalToCents,
} from "@/lib/member-discount";
import { AuthEntry } from "./auth-entry";
import { useSession } from "./session-provider";
import { BentoGallery, normalizeGalleryImageKey, type BentoGalleryHandle, type GalleryPhoto } from "./service-gallery";
import { ServiceReviewsSection, type EngagementSummarySync } from "./service-reviews";
import { ServiceLocationCard, ServiceMiniMapCard } from "./trip-route-map";
import "./service-booking.css";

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
function moneyCompact(value: string): string {
  if (!/^-?\d+(\.\d{1,2})?$/.test(value)) return "Chưa có giá";
  const [whole, fraction = ""] = value.split(".");
  const formatted = new Intl.NumberFormat("vi-VN").format(BigInt(whole));
  return `${formatted}${/[1-9]/.test(fraction) ? `,${fraction.padEnd(2, "0")}` : ""}đ`;
}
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

function hotelStayBaseCents(opt: Option): bigint {
  if (opt.nights && opt.nights.length > 0) {
    return opt.nights.reduce((sum, n) => sum + decimalToCents(n.price), BigInt(0));
  }
  return decimalToCents(opt.originalTotalAmount ?? opt.totalAmount ?? "0");
}

function isHotelOptionSelectable(opt: Option, targetChoice: Choice | null): boolean {
  if (!opt.available || !opt.quoteToken || opt.currency !== "VND") return false;
  if ((opt.availableRooms ?? 0) < 1) return false;
  if (opt.maxAdults == null) return false;
  const childrenCount = Number(targetChoice?.children ?? "0");
  if (childrenCount > 0 && opt.maxChildren == null) return false;
  return true;
}

function initializeHotelQuantities(
  roomIds: number[],
  optionsList: Option[],
  targetRooms: number,
  prev: Record<number, number>,
): Record<number, number> {
  if (roomIds.length === 0) return {};
  const byId = new Map<number, Option>();
  for (const o of optionsList) {
    if (o.roomTypeId != null) byId.set(o.roomTypeId, o);
  }
  const hasExactKeys =
    Object.keys(prev).length === roomIds.length &&
    roomIds.every((rid) => Object.prototype.hasOwnProperty.call(prev, rid));
  if (hasExactKeys) {
    const preserved: Record<number, number> = {};
    for (const rid of roomIds) {
      const avail = Math.max(0, byId.get(rid)?.availableRooms ?? 1);
      preserved[rid] = Math.max(0, Math.min(prev[rid] ?? 0, avail));
    }
    return preserved;
  }

  const next: Record<number, number> = {};
  if (roomIds.length === 1) {
    const rid = roomIds[0];
    const avail = Math.max(1, byId.get(rid)?.availableRooms ?? 1);
    next[rid] = Math.max(1, Math.min(targetRooms, avail));
    return next;
  }

  let assigned = 0;
  for (const rid of roomIds) {
    const avail = Math.max(0, byId.get(rid)?.availableRooms ?? 0);
    const initial = avail >= 1 ? 1 : 0;
    next[rid] = initial;
    assigned += initial;
  }
  let remaining = Math.max(0, targetRooms - assigned);
  for (const rid of roomIds) {
    if (remaining <= 0) break;
    const avail = Math.max(0, byId.get(rid)?.availableRooms ?? 0);
    const roomLeft = Math.max(0, avail - (next[rid] ?? 0));
    if (roomLeft > 0) {
      const add = Math.min(roomLeft, remaining);
      next[rid] += add;
      remaining -= add;
    }
  }
  return next;
}

function allocateGuestsToRooms(
  activeRooms: { option: Option; qty: number }[],
  totalAdults: number,
  totalChildren: number,
): { adults?: number; children?: number }[] {
  const result = activeRooms.map((): { adults?: number; children?: number } => ({}));
  if (activeRooms.length === 0) return result;

  if (totalAdults >= activeRooms.length) {
    const adultCounts: number[] = activeRooms.map((item) => {
      const cap = (item.option.maxAdults ?? 0) * item.qty;
      return cap >= 1 ? 1 : 0;
    });
    let remAdults = Math.max(0, totalAdults - adultCounts.reduce((a, b) => a + b, 0));
    for (let i = 0; i < activeRooms.length && remAdults > 0; i++) {
      const cap = (activeRooms[i].option.maxAdults ?? 0) * activeRooms[i].qty;
      const free = Math.max(0, cap - adultCounts[i]);
      const add = Math.min(free, remAdults);
      adultCounts[i] += add;
      remAdults -= add;
    }

    const childCounts = activeRooms.map(() => 0);
    let remChildren = Math.max(0, totalChildren);
    for (let i = 0; i < activeRooms.length && remChildren > 0; i++) {
      const cap = (activeRooms[i].option.maxChildren ?? 0) * activeRooms[i].qty;
      const add = Math.min(cap, remChildren);
      childCounts[i] += add;
      remChildren -= add;
    }

    for (let i = 0; i < activeRooms.length; i++) {
      result[i] = { adults: adultCounts[i], children: childCounts[i] };
    }
    return result;
  }

  // Fewer adults than room types: prioritize rooms with higher child capacity first.
  const order = activeRooms
    .map((item, idx) => ({
      idx,
      childCap: (item.option.maxChildren ?? 0) * item.qty,
      adultCap: (item.option.maxAdults ?? 0) * item.qty,
    }))
    .sort((a, b) => b.childCap - a.childCap || b.adultCap - a.adultCap || a.idx - b.idx);

  let remAdults = Math.max(0, totalAdults);
  let remChildren = Math.max(0, totalChildren);
  for (const entry of order) {
    if (remAdults <= 0) break;
    if (entry.adultCap < 1) continue;
    const assignedAdults = 1;
    remAdults -= assignedAdults;
    const assignedChildren = Math.min(entry.childCap, remChildren);
    remChildren -= assignedChildren;
    result[entry.idx] = { adults: assignedAdults, children: assignedChildren };
  }
  return result;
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
  return <CatLoader fullPage label="Đang tải thông tin dịch vụ…" />;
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
  const [selectedRoomIds, setSelectedRoomIds] = useState<number[]>([]);
  const [roomQuantities, setRoomQuantities] = useState<Record<number, number>>({});
  const [checked, setChecked] = useState<Choice | null>(null);
  const [contact, setContact] = useState<Contact | null>(null);
  const [specialRequest, setSpecialRequest] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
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
  const confirmDialogRef = useRef<HTMLDialogElement>(null);
  const alert = useRef<HTMLParagraphElement>(null);
  const modalErrorRef = useRef<HTMLParagraphElement>(null);
  const summaryHeading = useRef<HTMLHeadingElement>(null);
  const availabilitySection = useRef<HTMLElement>(null);
  const galleryRef = useRef<BentoGalleryHandle>(null);

  const place = placeState.value ?? peekApi<Place>(`/api/${service}/${id}`);
  const placeLoading = useMinLoading(!place && !placeState.error);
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

      const targetQty = Math.max(1, Number(targetChoice.quantity) || 1);
      const query: Record<string, string> =
        service === "hotels"
          ? targetQty > 1
            ? {
              checkIn: targetChoice.startDate,
              checkOut: targetChoice.endDate,
              quantity: "1",
            }
            : {
              checkIn: targetChoice.startDate,
              checkOut: targetChoice.endDate,
              quantity: "1",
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
    const checkedQty = Math.max(1, Number(checked.quantity) || 1);
    const query: Record<string, string> =
      service === "hotels"
        ? checkedQty > 1
          ? {
            checkIn: checked.startDate,
            checkOut: checked.endDate,
            quantity: "1",
          }
          : {
            checkIn: checked.startDate,
            checkOut: checked.endDate,
            quantity: "1",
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
        if (service === "hotels") {
          setSelectedRoomIds((prevIds) =>
            prevIds.filter((rid) => {
              const found = result.find((o) => o.roomTypeId === rid);
              return Boolean(found && isHotelOptionSelectable(found, checked));
            }),
          );
        }
      })
      .catch(() => { });
    return () => controller.abort();
  }, [user, checked, options, service, id]);

  // Sync floating confirmation <dialog>
  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (confirmOpen) {
      if (!dialog.open) dialog.showModal();
      requestAnimationFrame(() => summaryHeading.current?.focus({ preventScroll: true }));
    } else if (dialog.open) {
      dialog.close();
    }
  }, [confirmOpen]);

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
    requestAnimationFrame(() => {
      if (confirmOpen && modalErrorRef.current) {
        modalErrorRef.current.focus();
      } else {
        alert.current?.focus();
      }
    });
  }

  function change(name: keyof Choice, value: string) {
    setChoice((previous) => ({ ...previous, [name]: value }));
    setSelected(null);
    setSelectedRoomIds([]);
    setRoomQuantities({});
    setOptions(null);
    setChecked(null);
    setConfirmOpen(false);
    setError("");
    setNotice("");
  }

  function selectAttractionDate(nextDate: string) {
    const next = { ...choice, startDate: nextDate };
    setChoice(next);
    setSelected(null);
    setConfirmOpen(false);
    setError("");
    setNotice("");
    runAutoAvailability(next);
  }

  function updateAttractionQuantity(nextQty: number) {
    const clamped = String(Math.max(1, Math.min(1000, nextQty)));
    const next = { ...choice, quantity: clamped };
    setChoice(next);
    setSelected(null);
    setConfirmOpen(false);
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
    setConfirmOpen(false);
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
    const targetQty = Math.max(1, Number(choice.quantity) || 1);
    const query: Record<string, string> =
      service === "hotels"
        ? targetQty > 1
          ? {
            checkIn: choice.startDate,
            checkOut: choice.endDate,
            quantity: "1",
          }
          : {
            checkIn: choice.startDate,
            checkOut: choice.endDate,
            quantity: "1",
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
    setSelectedRoomIds([]);
    setRoomQuantities({});
    setConfirmOpen(false);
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

  function toggleHotelRoom(roomId: number) {
    if (!checked || busy || attempt) return;
    const targetRooms = Math.max(1, Number(checked.quantity) || 1);
    const maxTypes = Math.min(targetRooms, 10);
    setError("");
    setNotice("");
    if (targetRooms === 1) {
      setSelectedRoomIds((prev) => {
        if (prev.length === 1 && prev[0] === roomId) {
          setRoomQuantities({});
          return [];
        }
        setRoomQuantities({ [roomId]: 1 });
        return [roomId];
      });
      return;
    }
    setSelectedRoomIds((prev) => {
      if (prev.includes(roomId)) {
        const nextIds = prev.filter((rid) => rid !== roomId);
        setRoomQuantities({});
        return nextIds;
      }
      if (prev.length >= maxTypes) return prev;
      setRoomQuantities({});
      return [...prev, roomId];
    });
  }

  function openHotelConfirmModal() {
    if (!checked || !options || selectedRoomIds.length === 0) return;
    const targetRooms = Math.max(1, Number(checked.quantity) || 1);
    setRoomQuantities((prev) =>
      initializeHotelQuantities(selectedRoomIds, options, targetRooms, prev),
    );
    setError("");
    setConfirmOpen(true);
  }

  function removeHotelRoom(roomId: number) {
    if (busy || attempt) return;
    setSelectedRoomIds((prev) => prev.filter((rid) => rid !== roomId));
    setRoomQuantities((prev) => {
      const next = { ...prev };
      delete next[roomId];
      return next;
    });
    setError("");
  }

  function setHotelRoomQuantity(roomId: number, nextQty: number, maxAvail: number) {
    if (busy || attempt) return;
    const clamped = Math.max(0, Math.min(maxAvail, nextQty));
    setRoomQuantities((prev) => ({ ...prev, [roomId]: clamped }));
    setError("");
  }

  async function book() {
    if (sending.current || !checked) return;
    if (service === "hotels") {
      if (selectedRoomIds.length === 0) return;
    } else if (!selected) {
      return;
    }
    if (!user) {
      auth.current?.showModal();
      return;
    }
    if (attempt && attempt.userId !== user.id) {
      return showError(
        "Yêu cầu trước thuộc tài khoản khác. Đăng nhập lại tài khoản đã gửi yêu cầu để kiểm tra đơn hoặc thử lại.",
      );
    }

    let requestBody = "";
    if (service === "hotels") {
      const optionMap = new Map<number, Option>();
      for (const o of options ?? []) {
        if (o.roomTypeId != null) optionMap.set(o.roomTypeId, o);
      }
      const activeRooms = selectedRoomIds
        .map((rid) => ({ option: optionMap.get(rid), qty: roomQuantities[rid] ?? 0 }))
        .filter((x): x is { option: Option; qty: number } => Boolean(x.option && x.qty > 0));

      if (activeRooms.length === 0) {
        return showError("Vui lòng chọn số lượng ít nhất 1 phòng để đặt.");
      }
      if (activeRooms.length > 10) {
        return showError("Tối đa 10 loại phòng trong một đơn đặt.");
      }
      for (const { option, qty } of activeRooms) {
        if (qty > (option.availableRooms ?? 0)) {
          return showError(`${optionName(option)} chỉ còn ${option.availableRooms ?? 0} phòng trống.`);
        }
      }
      const totalAdultsReq = Number(checked.adults);
      const totalChildrenReq = Number(checked.children);
      const totalMaxAdults = activeRooms.reduce(
        (sum, x) => sum + (x.option.maxAdults ?? 0) * x.qty,
        0,
      );
      const totalMaxChildren = activeRooms.reduce(
        (sum, x) => sum + (x.option.maxChildren ?? 0) * x.qty,
        0,
      );
      if (totalAdultsReq > totalMaxAdults || totalChildrenReq > totalMaxChildren) {
        return showError(
          `Tổng sức chứa (${totalMaxAdults} người lớn, ${totalMaxChildren} trẻ em) chưa đủ cho ${totalAdultsReq} người lớn, ${totalChildrenReq} trẻ em.`,
        );
      }

      const allocations = allocateGuestsToRooms(activeRooms, totalAdultsReq, totalChildrenReq);
      let expectedCents = BigInt(0);
      const items = activeRooms.map(({ option, qty }, idx) => {
        const lineBaseCents = hotelStayBaseCents(option) * BigInt(qty);
        const lineDiscounted = applyMemberDiscountDecimalString(
          centsToDecimalString(lineBaseCents),
          true,
        );
        expectedCents += decimalToCents(lineDiscounted);
        const alloc = allocations[idx];
        return {
          placeId: id,
          expectedQuote: option.quoteToken,
          serviceType: "HOTEL",
          roomTypeId: option.roomTypeId,
          checkIn: checked.startDate,
          checkOut: checked.endDate,
          quantity: qty,
          ...(alloc?.adults !== undefined
            ? { adults: alloc.adults, children: alloc.children ?? 0 }
            : {}),
        };
      });
      requestBody = JSON.stringify({
        ...contactValue,
        expectedTotal: centsToDecimalString(expectedCents),
        items,
      });
    } else {
      const common = { placeId: id, expectedQuote: selected!.quoteToken };
      const item =
        service === "restaurants"
          ? {
            ...common,
            serviceType: "RESTAURANT",
            tableId: selected!.table?.id,
            date: checked.startDate,
            startTime: checked.startTime,
            endTime: checked.endTime,
            guestCount: Number(checked.guestCount),
          }
          : {
            ...common,
            serviceType: "ATTRACTION",
            ticketTypeId: selected!.ticketType?.id,
            date: checked.startDate,
            quantity: Number(checked.quantity),
          };
      const expectedTotal =
        service === "restaurants"
          ? "0"
          : selected!.totalAmount && selected!.discountPercent !== 5
            ? applyMemberDiscountDecimalString(selected!.totalAmount, true)
            : selected!.totalAmount;
      requestBody = JSON.stringify({ ...contactValue, expectedTotal, items: [item] });
    }

    const request =
      attempt ?? {
        userId: user.id,
        key: crypto.randomUUID(),
        body: requestBody,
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
      setConfirmOpen(false);
      setAttempt(null);
      setSelectedRoomIds([]);
      setRoomQuantities({});
      setSelected(null);
      setSpecialRequest("");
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
          setConfirmOpen(false);
          setSelected(null);
          setSelectedRoomIds([]);
          setRoomQuantities({});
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

  const hotelOptionById = useMemo(() => {
    const map = new Map<number, Option>();
    for (const o of options ?? []) {
      if (o.roomTypeId != null) map.set(o.roomTypeId, o);
    }
    return map;
  }, [options]);

  const targetRooms = Math.max(1, Number(checked?.quantity) || 1);
  const maxRoomTypes = Math.min(targetRooms, 10);
  const hasHotelSelection = service === "hotels" && Boolean(checked) && selectedRoomIds.length > 0;

  const hotelRoomsSummary = useMemo(() => {
    const empty = {
      entries: [] as {
        roomId: number;
        option: Option;
        qty: number;
        nightsCount: number;
        unitOriginalStr: string;
        unitDisplayStr: string;
        lineOriginalStr: string;
        lineDisplayStr: string;
        lineBaseCents: bigint;
      }[],
      totalActiveRooms: 0,
      originalTotalStr: "0.00",
      displayTotalStr: "0.00",
      totalMaxAdults: 0,
      totalMaxChildren: 0,
      capacityOk: false,
      stockOk: true,
    };
    if (service !== "hotels" || !checked) return empty;
    const nightsFallback = Math.max(
      1,
      Math.round((Date.parse(checked.endDate) - Date.parse(checked.startDate)) / 86400000) || 1,
    );
    const entries = selectedRoomIds
      .map((rid) => {
        const option = hotelOptionById.get(rid);
        if (!option) return null;
        const qty = roomQuantities[rid] ?? 0;
        const nightsCount = option.nights?.length ?? nightsFallback;
        const unitBaseCents = hotelStayBaseCents(option);
        const unitOriginalStr = centsToDecimalString(unitBaseCents);
        const unitDisplayStr = applyMemberDiscountDecimalString(unitOriginalStr, Boolean(user));
        const lineBaseCents = unitBaseCents * BigInt(qty);
        const lineOriginalStr = centsToDecimalString(lineBaseCents);
        const lineDisplayStr = applyMemberDiscountDecimalString(lineOriginalStr, Boolean(user));
        return {
          roomId: rid,
          option,
          qty,
          nightsCount,
          unitOriginalStr,
          unitDisplayStr,
          lineOriginalStr,
          lineDisplayStr,
          lineBaseCents,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));

    const active = entries.filter((e) => e.qty > 0);
    const totalActiveRooms = active.reduce((s, e) => s + e.qty, 0);
    const originalCents = active.reduce((s, e) => s + e.lineBaseCents, BigInt(0));
    const discountedCents = active.reduce((s, e) => s + decimalToCents(e.lineDisplayStr), BigInt(0));
    const totalMaxAdults = active.reduce((s, e) => s + (e.option.maxAdults ?? 0) * e.qty, 0);
    const totalMaxChildren = active.reduce((s, e) => s + (e.option.maxChildren ?? 0) * e.qty, 0);
    const reqAdults = Number(checked.adults);
    const reqChildren = Number(checked.children);
    const capacityOk =
      totalActiveRooms > 0 && reqAdults <= totalMaxAdults && reqChildren <= totalMaxChildren;
    const stockOk = active.every((e) => e.qty <= (e.option.availableRooms ?? 0));

    return {
      entries,
      totalActiveRooms,
      originalTotalStr: centsToDecimalString(originalCents),
      displayTotalStr: centsToDecimalString(discountedCents),
      totalMaxAdults,
      totalMaxChildren,
      capacityOk,
      stockOk,
    };
  }, [service, checked, selectedRoomIds, hotelOptionById, roomQuantities, user]);

  const total =
    service === "hotels"
      ? hasHotelSelection
        ? hotelRoomsSummary.displayTotalStr
        : null
      : selected
        ? service === "restaurants"
          ? "0"
          : selected.totalAmount && user && selected.discountPercent !== 5
            ? applyMemberDiscountDecimalString(selected.totalAmount, true)
            : selected.totalAmount
        : null;

  const originalTotal =
    service === "hotels"
      ? hasHotelSelection
        ? hotelRoomsSummary.originalTotalStr
        : null
      : selected && service !== "restaurants"
        ? selected.originalTotalAmount ?? selected.totalAmount ?? null
        : null;

  const discountAmountStr =
    user &&
    service !== "restaurants" &&
    originalTotal &&
    total &&
    originalTotal !== total
      ? centsToDecimalString(decimalToCents(originalTotal) - decimalToCents(total))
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

  // Keep 2-column layout ONLY for Restaurant F&B benefits; hotels & attractions stay full-width while checkout opens in a floating modal
  const showRestaurantTwoCol = service === "restaurants";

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

      {placeLoading && !placeState.error ? (
        <ServiceLoadingSkeleton />
      ) : !place ? (
        placeState.error ? (
          <section className="booking-card">
            <h1>{placeState.status === 404 ? "Không tìm thấy dịch vụ" : "Chi tiết dịch vụ"}</h1>
            <p role="alert">{placeState.error}</p>
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                clearApiCache();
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
                      {hasHotelSelection ? (
                        <button
                          type="button"
                          className="button primary hotel-filter-submit hotel-book-trigger"
                          disabled={busy || !!attempt}
                          onClick={openHotelConfirmModal}
                        >
                          {targetRooms > 1
                            ? `Đặt phòng (${selectedRoomIds.length} loại)`
                            : "Đặt phòng"}
                        </button>
                      ) : (
                        <button
                          type="submit"
                          className="button primary hotel-filter-submit"
                          disabled={busy || !!attempt}
                        >
                          {busy && !attempt ? "Đang kiểm tra…" : "Kiểm tra còn chỗ"}
                        </button>
                      )}
                    </form>
                    {options && checked && targetRooms > 1 ? (
                      <div className="hotel-multi-selection-bar" role="status">
                        <div className="hotel-multi-selection-copy">
                          <strong>
                            Đã chọn {selectedRoomIds.length}/{maxRoomTypes} loại phòng
                          </strong>
                        </div>
                        {selectedRoomIds.length > 0 ? (
                          <div className="hotel-selected-chips">
                            {selectedRoomIds.map((rid) => {
                              const opt = hotelOptionById.get(rid);
                              if (!opt) return null;
                              return (
                                <span key={rid} className="hotel-selected-chip">
                                  <span>{optionName(opt)}</span>
                                  <button
                                    type="button"
                                    aria-label={`Bỏ chọn ${optionName(opt)}`}
                                    disabled={busy || !!attempt}
                                    onClick={() => removeHotelRoom(rid)}
                                  >
                                    <Icon name="close" size={16} />
                                  </button>
                                </span>
                              );
                            })}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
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
                      {selected && checked ? (
                        <button
                          type="button"
                          className="button primary"
                          disabled={busy || !!attempt}
                          onClick={() => {
                            setError("");
                            setConfirmOpen(true);
                          }}
                        >
                          Đặt vé
                        </button>
                      ) : (
                        <button
                          type="submit"
                          className="button primary"
                          disabled={busy || !!attempt}
                        >
                          {busy && !attempt ? "Đang kiểm tra…" : "Kiểm tra còn chỗ"}
                        </button>
                      )}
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
                        {selected && checked ? (
                          <button
                            type="button"
                            className="button primary"
                            disabled={busy || !!attempt}
                            onClick={() => {
                              setError("");
                              setConfirmOpen(true);
                            }}
                          >
                            Đặt bàn
                          </button>
                        ) : (
                          <button
                            type="submit"
                            className="button primary"
                            disabled={busy || !!attempt}
                          >
                            {busy && !attempt ? "Đang kiểm tra…" : "Kiểm tra còn chỗ"}
                          </button>
                        )}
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
                      const isHotel = service === "hotels";
                      const roomId = o.roomTypeId ?? -1;
                      const isSelected = isHotel
                        ? selectedRoomIds.includes(roomId)
                        : Boolean(selected && optionId(selected) === optId);
                      const hotelSelectable = isHotel ? isHotelOptionSelectable(o, checked) : o.available;
                      const effectiveAvailable = isHotel ? hotelSelectable : o.available;
                      const effectiveReason =
                        isHotel && o.available && !hotelSelectable ? "MISSING_CAPACITY" : o.reason;
                      const limitReached =
                        isHotel &&
                        targetRooms > 1 &&
                        !isSelected &&
                        selectedRoomIds.length >= maxRoomTypes;
                      const roomMeta =
                        isHotel && o.roomTypeId != null
                          ? roomTypeById.get(o.roomTypeId)
                          : undefined;
                      const showOriginalPrice =
                        effectiveAvailable &&
                        o.discountPercent === 5 &&
                        o.originalTotalAmount &&
                        o.totalAmount &&
                        o.originalTotalAmount !== o.totalAmount;

                      // Hotels Room Matrix Row (30% Left / 70% Right)
                      if (isHotel) {
                        return (
                          <article
                            key={optId}
                            id={optId != null ? `room-row-${optId}` : undefined}
                            className={`service-option room-matrix-row ${isSelected ? "is-selected" : ""
                              } ${!effectiveAvailable ? "is-unavailable" : ""}`}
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
                                    {effectiveAvailable ? (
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
                                  <p className={effectiveAvailable ? "room-policy-green" : "booking-meta"}>
                                    <Icon name={effectiveAvailable ? "done" : "info"} size={16} />
                                    <span>
                                      {effectiveAvailable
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
                                  <strong className={effectiveAvailable ? "room-price-strong" : "room-price-unavail"}>
                                    {effectiveAvailable
                                      ? o.totalAmount != null
                                        ? `${money(o.totalAmount)}${targetRooms > 1 ? ` / phòng (${o.nights?.length ?? 1} đêm)` : ""}${o.discountPercent === 5
                                          ? " (Đã giảm 5% thành viên)"
                                          : ""
                                        }`
                                        : "Chưa có giá"
                                      : reasonText[effectiveReason ?? ""] ??
                                      "Chưa mở bán hoặc không đủ chỗ theo ngày đã chọn."}
                                  </strong>
                                  {effectiveAvailable ? (
                                    <span className="room-tax-note">
                                      {targetRooms > 1
                                        ? "Giá 1 phòng cho toàn kỳ · Chọn số lượng khi bấm Đặt phòng"
                                        : "Giá cấu hình cho toàn kỳ · Giữ tồn kho ngay khi đặt"}
                                    </span>
                                  ) : null}

                                  {effectiveAvailable ? (
                                    <button
                                      type="button"
                                      className={`button ${isSelected ? "hotel-deselect-btn" : "secondary"}`}
                                      disabled={
                                        busy ||
                                        !!attempt ||
                                        limitReached ||
                                        !o.quoteToken ||
                                        o.totalAmount == null ||
                                        o.currency !== "VND"
                                      }
                                      onClick={() => toggleHotelRoom(roomId)}
                                    >
                                      {isSelected
                                        ? "Hủy chọn"
                                        : limitReached
                                          ? `Đã đủ ${maxRoomTypes} loại`
                                          : "Chọn lựa chọn này"}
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
                                      setError("");
                                      setNotice("");
                                      setConfirmOpen(true);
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
                                    setError("");
                                    setNotice("");
                                    setConfirmOpen(true);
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

            {/* Right Column: Shown ONLY for Restaurant F&B Benefits */}
            {showRestaurantTwoCol ? (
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

      {/* Floating Booking Confirmation Modal */}
      <dialog
        ref={confirmDialogRef}
        className="tm-dialog account-dialog booking-confirm-dialog"
        aria-labelledby="booking-summary-title"
        onCancel={(e) => {
          if (busy || attempt) {
            e.preventDefault();
          } else {
            setConfirmOpen(false);
          }
        }}
        onClose={() => {
          if (!busy && !attempt) setConfirmOpen(false);
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget && !busy && !attempt) {
            setConfirmOpen(false);
          }
        }}
      >
        {checked && (service === "hotels" || selected) ? (
          <div className="booking-confirm-shell">
            <header className="booking-confirm-header">
              <button
                type="button"
                className="icon-button acc-modal-close booking-confirm-close"
                aria-label="Đóng xác nhận đặt chỗ"
                disabled={busy || !!attempt}
                onClick={() => setConfirmOpen(false)}
              >
                <Icon name="close" size={20} />
              </button>
              <h2 ref={summaryHeading} tabIndex={-1} id="booking-summary-title">
                Xác nhận thông tin đặt chỗ
              </h2>
              <div className="booking-confirm-pills">
                <span className="booking-confirm-pill">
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
                  <span>{place?.name}</span>
                </span>
                <span className="booking-confirm-pill">
                  <Icon name="date" size={16} />
                  <span>
                    {day(checked.startDate)}
                    {service === "hotels"
                      ? ` → ${day(checked.endDate)} (${hotelRoomsSummary.entries[0]?.nightsCount ?? Math.max(1, Math.round((Date.parse(checked.endDate) - Date.parse(checked.startDate)) / 86400000) || 1)} đêm)`
                      : service === "restaurants"
                        ? ` · ${checked.startTime}`
                        : ""}
                  </span>
                </span>
                <span className="booking-confirm-pill">
                  <Icon name="members" size={16} />
                  <span>
                    {service === "hotels"
                      ? `${checked.adults} người lớn${Number(checked.children) > 0 ? ` · ${checked.children} trẻ em` : ""}`
                      : service === "restaurants"
                        ? `${checked.guestCount} khách (${seatingArea})`
                        : `${checked.quantity} vé`}
                  </span>
                </span>
              </div>
            </header>

            <form
              className="booking-confirm-form"
              onSubmit={(e) => {
                e.preventDefault();
                setContact({ ...contactValue });
                setError("");
                if (!user) {
                  auth.current?.showModal();
                  return;
                }
                void book();
              }}
            >
              <div className="booking-confirm-body">
                <div className="booking-confirm-left">
                  <fieldset
                    className="booking-fields contact-fields"
                    disabled={busy || !!attempt}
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
                    <div className="booking-confirm-contact-grid">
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
                    </div>
                    <label>
                      Yêu cầu đặc biệt (không bắt buộc)
                      <textarea
                        name="specialRequest"
                        rows={4}
                        maxLength={500}
                        placeholder="Ví dụ: phòng tầng cao, giường đôi, nhận phòng sớm..."
                        value={specialRequest}
                        onChange={(e) => setSpecialRequest(e.target.value)}
                      />
                    </label>
                  </fieldset>

                  {error ? (
                    <p ref={modalErrorRef} tabIndex={-1} className="booking-error" role="alert">
                      {error}
                    </p>
                  ) : (
                    <p ref={modalErrorRef} tabIndex={-1} className="booking-error sr-only" role="alert" />
                  )}

                  {attempt && !busy ? (
                    <p className="booking-notice" role="status">
                      Chưa xác định kết quả yêu cầu. Thử lại dùng cùng mã yêu cầu để tránh tạo trùng; bạn cũng có thể kiểm tra{" "}
                      <button
                        type="button"
                        className="text-link"
                        onClick={() => {
                          setConfirmOpen(false);
                          window.dispatchEvent(
                            new CustomEvent("tripmate:open-account", {
                              detail: { mode: "bookings" },
                            }),
                          );
                        }}
                      >
                        đơn của tôi
                      </button>
                      .
                    </p>
                  ) : null}
                </div>

                <aside className="booking-confirm-summary-panel">
                  <h3>
                    {service === "hotels"
                      ? "Tóm tắt phòng đã chọn"
                      : service === "restaurants"
                        ? "Tóm tắt bàn đã chọn"
                        : "Tóm tắt vé đã chọn"}
                  </h3>

                  {service === "hotels" ? (
                    <div className="booking-confirm-rooms">
                      {hotelRoomsSummary.entries.length === 0 ? (
                        <div className="booking-confirm-empty">
                          <p>Bạn đã bỏ chọn tất cả loại phòng.</p>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={() => setConfirmOpen(false)}
                          >
                            Quay lại chọn phòng
                          </button>
                        </div>
                      ) : (
                        hotelRoomsSummary.entries.map((entry) => {
                          const maxAvail = Math.min(entry.option.availableRooms ?? 100, 100);
                          return (
                            <article
                              key={entry.roomId}
                              className={`booking-confirm-room-card ${entry.qty === 0 ? "is-zero" : ""}`}
                            >
                              <div className="booking-confirm-room-top">
                                <div>
                                  <h4>{optionName(entry.option)}</h4>
                                  <p className="booking-confirm-room-cap">
                                    Tối đa {entry.option.maxAdults ?? "—"} người lớn
                                    {(entry.option.maxChildren ?? 0) > 0
                                      ? ` · ${entry.option.maxChildren} trẻ em`
                                      : ""}
                                    {" · "}
                                    {entry.nightsCount} đêm
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  className="booking-room-remove-btn"
                                  aria-label={`Bỏ chọn ${optionName(entry.option)}`}
                                  disabled={busy || !!attempt}
                                  onClick={() => removeHotelRoom(entry.roomId)}
                                >
                                  <Icon name="close" size={16} />
                                </button>
                              </div>

                              <div className="booking-confirm-room-bottom">
                                <div
                                  className="booking-room-qty-stepper"
                                  aria-label={`Số lượng phòng ${optionName(entry.option)}`}
                                >
                                  <button
                                    type="button"
                                    aria-label={`Giảm số lượng ${optionName(entry.option)}`}
                                    disabled={busy || !!attempt || entry.qty <= 0}
                                    onClick={() =>
                                      setHotelRoomQuantity(entry.roomId, entry.qty - 1, maxAvail)
                                    }
                                  >
                                    <Icon name="minus" size={16} />
                                  </button>
                                  <span>{entry.qty}</span>
                                  <button
                                    type="button"
                                    aria-label={`Tăng số lượng ${optionName(entry.option)}`}
                                    disabled={busy || !!attempt || entry.qty >= maxAvail}
                                    onClick={() =>
                                      setHotelRoomQuantity(entry.roomId, entry.qty + 1, maxAvail)
                                    }
                                  >
                                    <Icon name="plus" size={16} />
                                  </button>
                                </div>

                                <div className="booking-confirm-room-subtotal">
                                  {entry.qty === 0 ? (
                                    <div className="booking-confirm-line-price">
                                      <span className="booking-room-zero-tag">Không đặt</span>
                                      <strong>0đ</strong>
                                    </div>
                                  ) : (
                                    <div className="booking-confirm-line-price">
                                      {user && entry.lineOriginalStr !== entry.lineDisplayStr ? (
                                        <span className="bento-price-old">
                                          {moneyCompact(entry.lineOriginalStr)}
                                        </span>
                                      ) : null}
                                      <strong>{moneyCompact(entry.lineDisplayStr)}</strong>
                                    </div>
                                  )}
                                </div>
                              </div>
                            </article>
                          );
                        })
                      )}

                      {hotelRoomsSummary.entries.length > 0 ? (
                        <div className="booking-confirm-room-alerts">
                          {hotelRoomsSummary.totalActiveRooms > 0 &&
                          hotelRoomsSummary.totalActiveRooms !== targetRooms ? (
                            <p className="booking-meta">
                              Đang đặt {hotelRoomsSummary.totalActiveRooms} phòng (tìm kiếm ban đầu:{" "}
                              {targetRooms} phòng).
                            </p>
                          ) : null}
                          {hotelRoomsSummary.totalActiveRooms === 0 ? (
                            <p className="booking-error" role="status">
                              Vui lòng chọn số lượng ít nhất 1 phòng để đặt.
                            </p>
                          ) : !hotelRoomsSummary.capacityOk ? (
                            <p className="booking-error" role="status">
                              Tổng sức chứa các phòng đã chọn (tối đa{" "}
                              {hotelRoomsSummary.totalMaxAdults} người lớn,{" "}
                              {hotelRoomsSummary.totalMaxChildren} trẻ em) chưa đủ cho{" "}
                              {checked.adults} người lớn, {checked.children} trẻ em.
                            </p>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  ) : selected ? (
                    <div className="booking-confirm-rooms">
                      <article className="booking-confirm-room-card">
                        <div className="booking-confirm-room-top">
                          <div>
                            <h4>{optionName(selected)}</h4>
                            <p className="booking-confirm-room-cap">
                              {service === "restaurants"
                                ? `1 bàn · ${checked.guestCount} khách (${seatingArea})`
                                : `${checked.quantity} vé · ${day(checked.startDate)}`}
                            </p>
                          </div>
                          <button
                            type="button"
                            className="booking-room-remove-btn"
                            aria-label={`Bỏ chọn ${optionName(selected)}`}
                            disabled={busy || !!attempt}
                            onClick={() => {
                              setSelected(null);
                              setConfirmOpen(false);
                            }}
                          >
                            <Icon name="close" size={16} />
                          </button>
                        </div>
                      </article>
                    </div>
                  ) : null}

                  <div className="booking-confirm-totals">
                    {discountAmountStr && originalTotal ? (
                      <>
                        <div className="booking-confirm-price-row">
                          <span>Giá gốc</span>
                          <span>{moneyCompact(originalTotal)}</span>
                        </div>
                        <div className="booking-confirm-price-row is-discount">
                          <span>
                            Ưu đãi thành viên <em className="booking-discount-pill">-5%</em>
                          </span>
                          <span className="booking-discount-value">
                            -{moneyCompact(discountAmountStr)}
                          </span>
                        </div>
                      </>
                    ) : null}
                    <div className="booking-confirm-total-row">
                      <span>
                        {service === "restaurants" ? "Tiền trả trước" : "Tổng thanh toán"}
                      </span>
                      <strong>{total == null ? "Chưa có giá" : moneyCompact(total)}</strong>
                    </div>
                    {!user && service !== "restaurants" ? (
                      <p className="booking-meta">
                        Đăng nhập thành viên TripMate để nhận ưu đãi -5%.
                      </p>
                    ) : null}
                    {service === "restaurants" ? (
                      <p className="booking-meta">Không bao gồm chi phí ăn uống.</p>
                    ) : null}
                  </div>
                </aside>
              </div>

              <footer className="booking-confirm-footer">
                <button
                  type="button"
                  className="button secondary booking-confirm-back-btn"
                  disabled={busy || !!attempt}
                  onClick={() => setConfirmOpen(false)}
                >
                  <Icon name="previous" size={16} />
                  <span>Quay lại</span>
                </button>
                <button
                  type="submit"
                  className="button booking-confirm-submit-btn"
                  disabled={
                    busy ||
                    (service === "hotels" &&
                      (hotelRoomsSummary.totalActiveRooms === 0 ||
                        !hotelRoomsSummary.capacityOk ||
                        !hotelRoomsSummary.stockOk))
                  }
                >
                  {busy
                    ? "Đang tạo đơn…"
                    : !user
                      ? "Đăng nhập để đặt"
                      : attempt
                        ? "Thử lại cùng yêu cầu"
                        : service === "hotels"
                          ? "Xác nhận đặt phòng"
                          : service === "restaurants"
                            ? "Xác nhận đặt bàn"
                            : "Xác nhận đặt vé"}
                </button>
              </footer>
            </form>
          </div>
        ) : null}
      </dialog>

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
