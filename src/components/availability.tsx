"use client";
import { useEffect, useState } from "react";
import { api, messageOf } from "@/lib/client-api";
type Option = {
  available: boolean;
  reason?: string;
  totalAmount?: string | null;
  originalTotalAmount?: string | null;
  discountPercent?: number;
  currency?: string;
  name?: string;
  ticketType?: { name: string };
  table?: { table_code: string };
};
export type AvailabilityState = Record<
  number,
  { options?: Option[]; error?: string }
>;
export function useAvailability(
  ids: number[],
  service: string,
  query: string,
  memberId: number | null = null,
) {
  const [state, setState] = useState<{
    key: string;
    values: AvailabilityState;
  }>({ key: "", values: {} });
  const idKey = ids.join(",");
  const key = `${service}:${idKey}:${query}:${memberId ?? "guest"}`;
  useEffect(() => {
    if (!query || !idKey) return;
    const controller = new AbortController();
    const queue = idKey.split(",").map(Number);
    async function worker() {
      while (queue.length && !controller.signal.aborted) {
        const id = queue.shift()!;
        let value: AvailabilityState[number];
        try {
          if (service === "attractions")
            await api(`/api/attractions/${id}/tickets`, {
              signal: controller.signal,
            });
          value = {
            options: await api<Option[]>(
              `/api/${service}/${id}/availability?${query}`,
              { signal: controller.signal },
            ),
          };
        } catch (e) {
          value = { error: messageOf(e) };
        }
        if (!controller.signal.aborted)
          setState((previous) => ({
            key,
            values: {
              ...(previous.key === key ? previous.values : {}),
              [id]: value,
            },
          }));
      }
    }
    void Promise.all([worker(), worker()]);
    return () => controller.abort();
  }, [service, idKey, query, key]);
  return state.key === key ? state.values : {};
}
const reasons: Record<string, string> = {
  MISSING_RATE: "Chưa cấu hình đủ giá",
  MISSING_INVENTORY: "Chưa mở bán theo ngày",
  MISSING_CAPACITY: "Chưa đủ thông tin sức chứa phòng",
  MISSING_SCHEDULE: "Chưa có lịch đặt",
  INSUFFICIENT_TICKETS: "Không đủ vé",
  UNSUPPORTED_CURRENCY: "Chưa hỗ trợ tiền tệ này",
  INSUFFICIENT_INVENTORY: "Không đủ phòng",
  OUTSIDE_SCHEDULE: "Ngoài lịch phục vụ",
  CAPACITY_EXCEEDED: "Không đủ sức chứa cho số khách",
  TIME_CONFLICT: "Khung giờ đã có khách",
  INACTIVE: "Ngừng phục vụ",
};
export function Availability({
  state,
  service,
  enabled,
}: {
  state?: AvailabilityState[number];
  service: string;
  enabled: boolean;
}) {
  if (!enabled)
    return (
      <p className="availability is-idle sr-only">
        Chọn đủ ngày và số lượng để kiểm tra còn chỗ.
      </p>
    );
  if (!state)
    return (
      <p className="availability is-loading" role="status">
        Đang kiểm tra còn chỗ…
      </p>
    );
  if (state.error)
    return (
      <p className="availability is-error" role="status">
        {state.error}
      </p>
    );
  const options = state.options ?? [];
  const available = options.filter((o) => o.available);
  const priced = available.filter(
    (o) =>
      o.currency === "VND" &&
      o.totalAmount != null &&
      Number.isFinite(Number(o.totalAmount)) &&
      Number(o.totalAmount) >= 0,
  );
  const statusClass = !options.length
    ? "is-unconfigured"
    : available.length
      ? "is-available"
      : "is-unavailable";
  return (
    <div className={`availability ${statusClass}`}>
      <strong className="availability-headline">
        {!options.length
          ? "Chưa cấu hình khả dụng"
          : available.length
            ? `${available.length} ${service === "hotels" ? "loại phòng" : service === "restaurants" ? "bàn phù hợp" : "loại vé"} còn chỗ`
            : "Không có lựa chọn khả dụng"}
      </strong>
      {!available.length && options.length > 0 && (
        <p className="availability-reason">
          {[
            ...new Set(
              options.map(
                (o) => reasons[o.reason ?? ""] ?? "Không đủ tồn vé theo ngày",
              ),
            ),
          ].join(" · ")}
        </p>
      )}
      {priced.length > 0 ? (
        <p className="availability-price">
          <span>Tổng từ</span>{" "}
          <strong>
            {Math.min(...priced.map((o) => Number(o.totalAmount))).toLocaleString(
              "vi-VN",
            )}{" "}
            VND
          </strong>{" "}
          <span>
            {priced.some((o) => o.discountPercent === 5)
              ? "· Đã giảm 5% thành viên"
              : "theo cấu hình TripMate"}
          </span>
        </p>
      ) : (
        <p className="availability-reason">
          {service === "restaurants"
            ? "Tiền ăn chưa bao gồm; giữ bàn không trả trước."
            : "Chưa có giá khả dụng cho lựa chọn này."}
        </p>
      )}
      {service === "hotels" && (
        <p className="availability-note">
          Giá tính theo số phòng và toàn kỳ lưu trú. Xem chi tiết để kiểm tra sức chứa và chọn phòng.
        </p>
      )}
      <small>
        Tình trạng tại lúc kiểm tra; chưa giữ chỗ. Giá cấu hình có thể là dữ
        liệu đồ án.
      </small>
    </div>
  );
}
