export type TripStatus = "DRAFT" | "PLANNED" | "COMPLETED";
export type TripRole = "OWNER" | "EDITOR" | "VIEWER";

export type TripListItem = {
  id: number;
  owner_id: number;
  title: string;
  description: string | null;
  destination_id: number | null;
  start_date: string;
  end_date: string;
  estimated_budget: string;
  currency: string;
  status: TripStatus;
  created_at: string;
  destination: { id: number; name: string } | null;
  members: { role: TripRole }[];
  _count: { days: number; members: number; bookings: number };
};

export type TripPlaceRef = {
  id: number;
  name: string;
  kind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  address_full?: string | null;
  latitude?: string | number | null;
  longitude?: string | number | null;
  place_images?: { url: string }[];
};

export type Coordinates = {
  lat: number;
  lng: number;
};

export type RouteLegEstimate = {
  straightKm: number;
  roadKm: number;
  durationMinutes: number;
};

export type TripItem = {
  id: number;
  trip_day_id: number;
  place_id: number | null;
  title: string;
  note: string | null;
  start_minute: number | null;
  end_minute: number | null;
  sort_order: number;
  estimated_cost: string;
  actual_cost: string | null;
  place: TripPlaceRef | null;
};

export type TripDay = {
  id: number;
  trip_id: number;
  day_number: number;
  trip_date: string;
  note: string | null;
  items: TripItem[];
};

export type TripMember = {
  user_id: number;
  role: TripRole;
  joined_at: string;
  user: { full_name: string; email?: string };
};

export type TripLinkedBooking = {
  trip_id: number;
  booking_id: number;
  booking: {
    id: number;
    booking_code: string;
    total_amount: string;
    currency: string;
    status: string;
    items: {
      id: number;
      service_name: string;
      option_name: string | null;
      service_type: "HOTEL" | "RESTAURANT" | "ATTRACTION";
      start_date: string;
      end_date: string;
    }[];
  };
};

export type TripDetail = {
  id: number;
  owner_id: number;
  title: string;
  description: string | null;
  destination_id: number | null;
  start_date: string;
  end_date: string;
  estimated_budget: string;
  currency: string;
  status: TripStatus;
  created_at: string;
  updated_at: string;
  destination: { id: number; name: string } | null;
  days: TripDay[];
  members: TripMember[];
  bookings: TripLinkedBooking[];
};

export type TripBudget = {
  currency: string;
  budget: string;
  estimatedCost: string;
  actualCost: string;
  missingActualCosts: number;
  remainingBudget: string;
  overBudget: boolean;
  linkedBookingAmount: string;
  linkedBookingAmountIncludedInEstimatedCost: boolean;
};

export const tripStatuses: Record<TripStatus, string> = {
  DRAFT: "Bản nháp",
  PLANNED: "Đã lên kế hoạch",
  COMPLETED: "Hoàn tất",
};

export const tripRoles: Record<TripRole, string> = {
  OWNER: "Chủ chuyến đi",
  EDITOR: "Biên tập",
  VIEWER: "Chỉ xem",
};

export const placeKinds: Record<string, string> = {
  HOTEL: "Khách sạn",
  RESTAURANT: "Nhà hàng",
  ATTRACTION: "Điểm tham quan",
};

const receiptPattern = /^\[TripMate-request:[a-f0-9-]{36}:[a-f0-9]{64}\]\n?/;
const legacyItemNotePattern =
  /\n?\[(?:Dự toán do người dùng xác nhận, không phải giá booking\.|Chưa có dự toán; chưa bao gồm trong tổng chi phí\.)\]/g;

export function cleanTripDescription(value: string | null | undefined): string {
  return (value ?? "").replace(receiptPattern, "");
}

export function cleanTripItemNote(value: string | null | undefined): string {
  return (value ?? "").replace(legacyItemNotePattern, "").trim();
}

export function isoDate(value: string): string {
  return value.slice(0, 10);
}

export function formatTripDate(value: string): string {
  const [year, month, day] = isoDate(value).split("-");
  return day && month && year ? `${day}/${month}/${year}` : value;
}

export function minutesToTime(minutes: number | null | undefined): string {
  if (minutes == null || !Number.isFinite(minutes)) return "";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function formatTripMoney(amount: string | number, currency = "VND"): string {
  return `${Number(amount).toLocaleString("vi-VN")} ${currency}`;
}

export function datesInRange(start: string, end: string): string[] {
  const a = Date.parse(`${isoDate(start)}T00:00:00Z`);
  const b = Date.parse(`${isoDate(end)}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return [];
  const count = Math.round((b - a) / 86400000) + 1;
  if (count > 90) return [];
  return Array.from({ length: count }, (_, i) => new Date(a + i * 86400000).toISOString().slice(0, 10));
}

export function parseCoordinates(
  latitude: string | number | null | undefined,
  longitude: string | number | null | undefined,
): Coordinates | null {
  if (latitude == null || longitude == null || latitude === "" || longitude === "") return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
  if (lat === 0 && lng === 0) return null;
  return { lat, lng };
}

export function haversineKm(a: Coordinates, b: Coordinates): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

export function estimateRoadLeg(a: Coordinates, b: Coordinates): RouteLegEstimate {
  const straightKm = haversineKm(a, b);
  if (straightKm < 0.03) {
    return { straightKm: 0, roadKm: 0, durationMinutes: 0 };
  }
  const roadKm = straightKm * 1.28;
  const speedKmh = roadKm < 1.5 ? 20 : roadKm < 25 ? 28 : 45;
  const durationMinutes = Math.max(3, Math.round((roadKm / speedKmh) * 60));
  return { straightKm, roadKm, durationMinutes };
}

export function formatDistanceKm(km: number): string {
  if (!Number.isFinite(km) || km <= 0) return "Cùng địa điểm";
  if (km < 0.1) return "< 0,1 km";
  return `${km.toLocaleString("vi-VN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;
}

export function formatTravelDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "Dưới 1 phút";
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} phút`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h} giờ ${m} phút` : `${h} giờ`;
}

export function formatShortDuration(minutes: number): string {
  if (!Number.isFinite(minutes) || minutes <= 0) return "1 ph";
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} ph`;
  const h = Math.floor(rounded / 60);
  const m = rounded % 60;
  return m > 0 ? `${h}g ${m}p` : `${h}g`;
}

export function googleMapsPlaceUrl(params: {
  lat?: number | null;
  lng?: number | null;
  name?: string | null;
  address?: string | null;
}): string {
  if (params.lat != null && params.lng != null && Number.isFinite(params.lat) && Number.isFinite(params.lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${params.lat},${params.lng}`;
  }
  const query = [params.name, params.address].filter(Boolean).join(", ") || "Việt Nam";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

export function googleMapsDirectionsUrl(points: Coordinates[]): string | null {
  if (points.length < 2) return null;
  const first = points[0];
  const last = points[points.length - 1];
  const url = new URL("https://www.google.com/maps/dir/");
  url.searchParams.set("api", "1");
  url.searchParams.set("origin", `${first.lat},${first.lng}`);
  url.searchParams.set("destination", `${last.lat},${last.lng}`);
  url.searchParams.set("travelmode", "driving");
  if (points.length > 2) {
    const waypoints = points
      .slice(1, 10)
      .map((p) => `${p.lat},${p.lng}`)
      .join("|");
    url.searchParams.set("waypoints", waypoints);
  }
  return url.toString();
}

export function googleMapsEmbedUrl(params: {
  lat?: number | null;
  lng?: number | null;
  query?: string | null;
  zoom?: number;
}): string {
  const z = params.zoom ?? 15;
  const q =
    params.lat != null && params.lng != null && Number.isFinite(params.lat) && Number.isFinite(params.lng)
      ? `${params.lat},${params.lng}`
      : params.query || "Việt Nam";
  return `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=${z}&hl=vi&output=embed`;
}
