export type BookingItem = {
  id: number;
  place_id: number;
  service_type: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  service_name: string;
  option_name: string | null;
  start_date: string;
  end_date: string;
  quantity: number;
  unit_price: string;
  subtotal: string;
  pricing_snapshot: unknown;
  reservation?: {
    start_minute: number;
    end_minute: number;
    guest_count: number;
  } | null;
};

export type Booking = {
  id: number;
  booking_code: string;
  status: string;
  total_amount: string;
  currency: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string;
  created_at: string;
  items: BookingItem[];
  payments: { id: number; status: string; amount: string; currency: string }[];
  history?: {
    id: number;
    old_status: string | null;
    new_status: string;
    note: string | null;
    created_at: string;
  }[];
  cancellation: {
    canCancel: boolean;
    deadline: string | null;
    reason: string | null;
    policy: string;
    holdPolicy: string;
    refundEligibleAmount?: string;
  };
};

export const bookingStatuses: Record<string, string> = {
  PENDING: "Chờ xử lý",
  CONFIRMED: "Đã xác nhận",
  CANCELLED: "Đã hủy",
  COMPLETED: "Hoàn tất",
};
export const paymentStatuses: Record<string, string> = {
  PENDING: "Chờ thanh toán",
  PAID: "Đã thanh toán",
  FAILED: "Không thành công",
  REFUNDED: "Đã hoàn tiền",
};

/** Display Decimal JSON without converting the monetary value to floating point. */
export function bookingMoney(value: string, currency = "VND") {
  if (!/^-?\d+(\.\d{1,2})?$/.test(value)) return "Chưa có giá";
  const [whole, fraction = ""] = value.split(".");
  const formatted = new Intl.NumberFormat("vi-VN").format(BigInt(whole));
  return `${formatted}${/[1-9]/.test(fraction) ? `,${fraction.padEnd(2, "0")}` : ""} ${currency}`;
}

export function bookingDate(value: string) {
  const [year, month, day] = value.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

export function bookingDateTime(value: string) {
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function bookingTime(minute: number) {
  return `${Math.floor(minute / 60).toString().padStart(2, "0")}:${(minute % 60).toString().padStart(2, "0")}`;
}

export function bookingItemWhen(item: BookingItem) {
  if (item.service_type === "HOTEL")
    return `${bookingDate(item.start_date)} → ${bookingDate(item.end_date)}`;
  const time = item.reservation
    ? ` · ${bookingTime(item.reservation.start_minute)}–${bookingTime(item.reservation.end_minute)}`
    : "";
  return `${bookingDate(item.start_date)}${time}`;
}

export function bookingItemQuantity(item: BookingItem) {
  if (item.service_type === "HOTEL") return `${item.quantity} phòng`;
  if (item.service_type === "ATTRACTION") return `${item.quantity} vé`;
  return item.reservation ? `1 bàn · ${item.reservation.guest_count} khách` : "1 bàn";
}
