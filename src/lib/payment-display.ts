import type { Booking } from "./booking-display";

export type PaymentAttempt = {
  id: string; bookingId: number; paymentId: number; reference: string;
  status: "AWAITING_CONFIRMATION" | "PROCESSING" | "SUCCEEDED" | "FAILED" | "CANCELLED" | "EXPIRED";
  amount: string; currency: string; expiresAt: string; createdAt: string; updatedAt: string;
  transactionReference: string | null; paidAt: string | null;
  checkoutUrl: string; confirmationUrl?: string; canConfirm: boolean; canCancel: boolean;
};
export type PaymentRefund = {
  id: string; status: "PENDING" | "PROCESSING" | "SUCCEEDED" | "FAILED";
  amount: string; currency: string; reference: string; createdAt: string; updatedAt: string; canRetry: boolean;
};
export type Checkout = {
  booking: Booking; noPrepayment: boolean; canPay: boolean;
  methods: { id: "ONLINE"; label: string }[];
  payment: { id: number; status: string; amount: string; currency: string; payment_method?: string; paid_at?: string | null; transaction_reference?: string | null } | null;
  latestAttempt: PaymentAttempt | null; attempts: PaymentAttempt[]; refund: PaymentRefund | null;
  paidAmount: string; outstandingAmount: string; refundEligibleAmount: string;
  unavailableReason: string | null;
  history?: { id: number | string; kind: string; status: string; createdAt: string; note?: string | null }[];
};
export type PaymentResult = { attempt: PaymentAttempt; checkout: Checkout };
export const attemptLabels: Record<PaymentAttempt["status"], string> = {
  AWAITING_CONFIRMATION: "Chờ xác nhận thanh toán", PROCESSING: "Đang xử lý",
  SUCCEEDED: "Thanh toán thành công", FAILED: "Thanh toán không thành công",
  CANCELLED: "Giao dịch đã hủy", EXPIRED: "Phiên thanh toán đã hết hạn",
};
export const refundLabels: Record<PaymentRefund["status"], string> = {
  PENDING: "Đã tiếp nhận yêu cầu hoàn tiền", PROCESSING: "Đang hoàn tiền",
  SUCCEEDED: "Đã hoàn tiền", FAILED: "Hoàn tiền chưa thành công",
};

// Provenance suffixes in source labels are technical dataset annotations;
// the stored booking snapshot remains unchanged.
export const paymentOptionLabel = (value: string | null) => value?.replace(/\s*[—–-]\s*dữ liệu đồ án\s*$/iu, "") ?? "Lựa chọn đã đặt";
