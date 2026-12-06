export class RequestError extends Error {
  constructor(
    message: string,
    public status: number,
    public code?: string,
  ) {
    super(message);
  }
}

const CACHE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 100;

type CacheEntry = {
  data: unknown;
  pagination?: Pagination;
  freshUntil: number;
};

const getCache = new Map<string, CacheEntry>();

export function clearApiCache() {
  getCache.clear();
}

export function peekApi<T>(url: string): T | undefined {
  return getCache.get(url)?.data as T | undefined;
}

export function peekApiPage<T>(
  url: string,
): { data: T[]; pagination: Pagination } | undefined {
  const hit = getCache.get(url);
  return hit?.pagination
    ? { data: hit.data as T[], pagination: hit.pagination }
    : undefined;
}

function isCacheableGet(url: string, method: string): boolean {
  if (typeof window === "undefined" || method !== "GET") return false;
  if (
    url.includes("/availability") ||
    url.startsWith("/api/payments/") ||
    url.startsWith("/api/auth/reset-password/verify")
  ) {
    return false;
  }
  return true;
}

async function responseBody<T>(
  url: string,
  options: RequestInit = {},
): Promise<{ data: T; pagination?: Pagination }> {
  const method = (options.method ?? "GET").toUpperCase();
  const cacheable = isCacheableGet(url, method);

  if (cacheable) {
    const hit = getCache.get(url);
    if (hit && Date.now() < hit.freshUntil) {
      return { data: hit.data as T, pagination: hit.pagination };
    }
  }

  const response = await fetch(url, {
    ...options,
    cache: "no-store",
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...(method !== "GET" ? { "X-TripMate-CSRF": "1" } : {}),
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

  if (cacheable) {
    if (!getCache.has(url) && getCache.size >= MAX_CACHE_ENTRIES) {
      const oldest = getCache.keys().next().value;
      if (oldest !== undefined) getCache.delete(oldest);
    }
    getCache.delete(url);
    getCache.set(url, {
      data: body.data,
      pagination: body.pagination,
      freshUntil: Date.now() + CACHE_TTL_MS,
    });
  } else if (method !== "GET") {
    getCache.clear();
  }
  return body;
}

export type Pagination = {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
};

export async function api<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  return (await responseBody<T>(url, options)).data;
}

export async function apiPage<T>(
  url: string,
  options: RequestInit = {},
): Promise<{ data: T[]; pagination: Pagination }> {
  const body = await responseBody<T[]>(url, options);
  if (!body.pagination)
    throw new Error("Máy chủ chưa trả thông tin phân trang.");
  return { data: body.data, pagination: body.pagination };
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
