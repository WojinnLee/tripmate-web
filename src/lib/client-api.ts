export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}
async function responseBody<T>(
  url: string,
  options: RequestInit = {},
): Promise<{ data: T; pagination?: Pagination }> {
  const response = await fetch(url, {
    ...options,
    cache: "no-store",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(options.method && options.method !== "GET"
        ? { "X-TripMate-CSRF": "1" }
        : {}),
      ...options.headers,
    },
    signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(20000)])
      : AbortSignal.timeout(20000),
  }).catch(() => {
    throw new Error(
      "Không thể kết nối hoặc yêu cầu đã hết thời gian. Vui lòng thử lại.",
    );
  });
  const body = await response.json().catch(() => {
    throw new Error("Máy chủ chưa trả về kết quả hợp lệ. Vui lòng thử lại.");
  });
  if (!response.ok || !body.success)
    throw new RequestError(
      body.message || "Không thể hoàn tất yêu cầu. Vui lòng thử lại.",
      response.status,
      body.error?.code,
    );
  return body;
}
export type Pagination = { page: number; limit: number; total: number; totalPages: number };
export async function api<T>(url: string, options: RequestInit = {}): Promise<T> {
  return (await responseBody<T>(url, options)).data;
}
export async function apiPage<T>(url: string, options: RequestInit = {}): Promise<{data: T[]; pagination: Pagination}> {
  const body = await responseBody<T[]>(url, options);
  if (!body.pagination) throw new Error("Máy chủ chưa trả thông tin phân trang.");
  return {data: body.data, pagination: body.pagination};
}
export const messageOf = (error: unknown) =>
  error instanceof Error
    ? error.message
    : "Không thể kết nối. Vui lòng thử lại.";
export function todayVN() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}
