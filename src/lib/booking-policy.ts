type CancellationBooking = {
  status: string;
  payments?: { status: string; amount: { toString(): string } }[];
  items: { start_date: Date; reservation?: { start_minute: number } | null }[];
};

export const cancellationPolicy = "Hủy toàn bộ đơn trước 00:00 ngày nhận phòng/ngày dùng vé, hoặc trước giờ đặt bàn (giờ Việt Nam). Đơn nhiều dịch vụ áp dụng mốc bắt đầu sớm nhất.";
export const bookingHoldPolicy = "Đơn chờ xử lý đã giữ chỗ; chưa tự hết hạn. Chỗ được giải phóng khi đơn được hủy hợp lệ; các đơn chờ cần được xử lý thủ công.";

// MySQL DATE is represented at UTC midnight. Service times are UTC+07:00.
export function serviceInstant(date: Date, minute: number) {
  return date.getTime() + (minute - 420) * 60000;
}

export function withBookingPolicy<T extends CancellationBooking>(booking: T, now = Date.now()) {
  const cutoff = booking.items.length
    ? Math.min(...booking.items.map(item => serviceInstant(item.start_date, item.reservation?.start_minute ?? 0)))
    : null;
  const statusAllows = booking.status === "PENDING" || booking.status === "CONFIRMED";
  const canCancel = statusAllows && cutoff !== null && cutoff > now;
  const reason = canCancel ? null
    : !statusAllows ? "Đơn đã hủy hoặc hoàn thành, không thể hủy thêm."
    : "Đã đến hạn bắt đầu dịch vụ, không thể hủy đơn.";
  return {
    ...booking,
    cancellation: {
      canCancel,
      refundEligibleAmount: canCancel ? booking.payments?.find(p => p.status === "PAID")?.amount.toString() ?? "0" : "0",
      deadline: cutoff === null ? null : new Date(cutoff).toISOString(),
      reason,
      policy: cancellationPolicy,
      holdPolicy: bookingHoldPolicy,
    },
  };
}
