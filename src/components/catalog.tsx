"use client";
import { todayVN } from "@/lib/client-api";
import { Availability, useAvailability } from "./availability";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { DestinationChoice } from "./search-choices";
import {
  AttractionDateField,
  AttractionTicketField,
  HotelDateRangeField,
  HotelPartyField,
  RestaurantDateTimeField,
  RestaurantPartyField,
  daysBetweenISO,
} from "./search-fields";
import { PlaceCard, type PlaceCardItem } from "./place-card";
import { Icon } from "@/components/ui/icon";
import { useSession } from "./session-provider";
const services = [
  { id: "hotels", label: "Khách sạn", icon: "hotel" },
  { id: "restaurants", label: "Nhà hàng", icon: "restaurant" },
  { id: "attractions", label: "Điểm tham quan", icon: "place" },
] as const;
const SORT_OPTIONS = [
  { value: "recommended", label: "Đề xuất" },
  { value: "price_asc", label: "Giá thấp đến cao" },
  { value: "price_desc", label: "Giá cao đến thấp" },
  { value: "rating_desc", label: "Đánh giá cao nhất" },
  { value: "name_asc", label: "Tên A–Z" },
  { value: "newest", label: "Mới nhất" },
] as const;
type Result = {
  data: PlaceCardItem[];
  pagination: { total: number; totalPages: number; page: number };
};
const CATALOG_TTL_MS = 30_000;
const catalogCache = new Map<string, { result: Result; freshUntil: number }>();
function paginationItems(current: number, total: number): (number | "ellipsis")[] {
  if (total <= 7) {
    return Array.from({ length: total }, (_, i) => i + 1);
  }
  if (current <= 4) {
    return [1, 2, 3, 4, 5, "ellipsis", total];
  }
  if (current >= total - 3) {
    return [1, "ellipsis", total - 4, total - 3, total - 2, total - 1, total];
  }
  return [1, "ellipsis", current - 1, current, current + 1, "ellipsis", total];
}
function parsePositiveInt(raw: string | null | undefined, fallback: number, min = 1, max = 1000): number {
  const n = Number.parseInt(String(raw ?? ""), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function SearchForm({
  service,
  initialRegion,
  initialStars,
  initialSort,
  draft,
  onDraft,
}: {
  service: string;
  initialRegion: string;
  initialStars: string;
  initialSort: string;
  draft: Record<string, string>;
  onDraft: (value: Record<string, string>) => void;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const dates = useSearchParams();
  const valueOf = (name: string) => draft[name] ?? dates.get(name);
  const minDate = todayVN();

  const [regionValue, setRegionValue] = useState(draft.region ?? initialRegion);
  const [startDate, setStartDate] = useState(valueOf("startDate") ?? "");
  const [endDate, setEndDate] = useState(valueOf("endDate") ?? "");
  const [rooms, setRooms] = useState(() => parsePositiveInt(valueOf("rooms"), 1, 1, 100));
  const [adults, setAdults] = useState(() =>
    parsePositiveInt(
      valueOf("adults") ?? (service === "attractions" ? valueOf("quantity") : null),
      service === "attractions" ? 1 : 2,
      1,
      1000,
    ),
  );
  const [childrenCount, setChildrenCount] = useState(() =>
    parsePositiveInt(valueOf("children"), 0, 0, 1000),
  );
  const [guestCount, setGuestCount] = useState(() =>
    parsePositiveInt(valueOf("guestCount"), 2, 1, 1000),
  );
  const [startTime, setStartTime] = useState(valueOf("startTime") ?? "12:00");
  const [endTime, setEndTime] = useState(valueOf("endTime") ?? "13:00");
  const [error, setError] = useState("");

  function commitDraft(patch: Record<string, string>) {
    onDraft({
      region: regionValue,
      startDate,
      endDate,
      rooms: String(rooms),
      adults: String(adults),
      children: String(childrenCount),
      guestCount: String(guestCount),
      quantity: String(adults + childrenCount),
      startTime,
      endTime,
      ...(initialStars ? { stars: initialStars } : {}),
      ...patch,
    });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams({ service, submitted: "1" });
    for (const name of [
      "region",
      "search",
      "stars",
      "sort",
      "startDate",
      "endDate",
      "rooms",
      "adults",
      "children",
      "guestCount",
      "quantity",
      "startTime",
      "endTime",
    ]) {
      const value = String(form.get(name) ?? "").trim();
      if (value) params.set(name, value);
    }
    setError("");
    const start = String(form.get("startDate") ?? "").trim();
    const end = String(form.get("endDate") ?? "").trim();
    if (!start) {
      setError(
        service === "hotels"
          ? "Vui lòng chọn ngày nhận phòng và trả phòng."
          : service === "restaurants"
            ? "Vui lòng chọn ngày dùng bữa."
            : "Vui lòng chọn ngày tham quan.",
      );
      return;
    }
    if (service === "hotels" && (!end || end <= start)) {
      setError("Ngày trả phòng phải sau ngày nhận phòng.");
      return;
    }
    if (start < todayVN()) {
      setError("Không thể tìm ngày trong quá khứ.");
      return;
    }
    if (service === "hotels" && daysBetweenISO(start, end) > 31) {
      setError("Tối đa 31 đêm mỗi lần tìm kiếm.");
      return;
    }
    if (
      service === "restaurants" &&
      String(form.get("endTime")) <= String(form.get("startTime"))
    ) {
      setError("Giờ kết thúc phải sau giờ bắt đầu.");
      return;
    }
    router.push(`/?${params}#catalog`, { scroll: false });
    document.getElementById("catalog")?.scrollIntoView({ block: "start" });
  }

  return (
    <form
      ref={formRef}
      className="search-form"
      noValidate
      onSubmit={submit}
      action="/"
      onChange={(e) =>
        onDraft(
          Object.fromEntries(
            [...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v)]),
          ),
        )
      }
    >
      <input type="hidden" name="service" value={service} />
      {initialStars && <input type="hidden" name="stars" value={initialStars} />}
      {initialSort && <input type="hidden" name="sort" value={initialSort} />}

      <div className="search-bar" data-service={service}>
        <DestinationChoice
          service={service}
          initialValue={regionValue}
          onValueChange={(value) => {
            setRegionValue(value);
            commitDraft({ region: value });
          }}
        />

        {service === "hotels" && (
          <>
            <HotelDateRangeField
              startDate={startDate}
              endDate={endDate}
              minDate={minDate}
              onStartDateChange={(value) => {
                setStartDate(value);
                setError("");
                commitDraft({ startDate: value });
              }}
              onEndDateChange={(value) => {
                setEndDate(value);
                setError("");
                commitDraft({ endDate: value });
              }}
            />
            <HotelPartyField
              rooms={rooms}
              adults={adults}
              childrenCount={childrenCount}
              onRoomsChange={(value) => {
                setRooms(value);
                commitDraft({ rooms: String(value) });
              }}
              onAdultsChange={(value) => {
                setAdults(value);
                commitDraft({ adults: String(value) });
              }}
              onChildrenChange={(value) => {
                setChildrenCount(value);
                commitDraft({ children: String(value) });
              }}
            />
          </>
        )}

        {service === "restaurants" && (
          <>
            <RestaurantDateTimeField
              startDate={startDate}
              startTime={startTime}
              endTime={endTime}
              minDate={minDate}
              onStartDateChange={(value) => {
                setStartDate(value);
                setError("");
                commitDraft({ startDate: value });
              }}
              onStartTimeChange={(value) => {
                setStartTime(value);
                setError("");
                commitDraft({ startTime: value });
              }}
              onEndTimeChange={(value) => {
                setEndTime(value);
                setError("");
                commitDraft({ endTime: value });
              }}
            />
            <RestaurantPartyField
              guestCount={guestCount}
              onGuestCountChange={(value) => {
                setGuestCount(value);
                commitDraft({ guestCount: String(value) });
              }}
            />
          </>
        )}

        {service === "attractions" && (
          <>
            <AttractionDateField
              startDate={startDate}
              minDate={minDate}
              onStartDateChange={(value) => {
                setStartDate(value);
                setError("");
                commitDraft({ startDate: value });
              }}
            />
            <AttractionTicketField
              adults={adults}
              childrenCount={childrenCount}
              onAdultsChange={(value) => {
                setAdults(value);
                commitDraft({
                  adults: String(value),
                  quantity: String(value + childrenCount),
                });
              }}
              onChildrenChange={(value) => {
                setChildrenCount(value);
                commitDraft({
                  children: String(value),
                  quantity: String(adults + value),
                });
              }}
            />
          </>
        )}

        <button className="button primary search-button" type="submit">
          <Icon name="search" size={18} aria-hidden="true" />
          <span>Tìm kiếm</span>
        </button>
      </div>

      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
    </form>
  );
}
export function Catalog({ children }: { children: ReactNode }) {
  const { user } = useSession();
  const router = useRouter();
  const params = useSearchParams();
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>(
    {},
  );
  const service =
    services.find((x) => x.id === params.get("service"))?.id ?? "hotels";
  const region = (params.get("region") ?? "").slice(0, 255);
  const draftQuery = new URLSearchParams(params);
  for (const key of ["service", "page", "submitted", "sort"]) draftQuery.delete(key);
  draftQuery.sort();
  const draftKey = `${service}:${draftQuery}`;
  const search = (params.get("search") ?? "").slice(0, 255);
  const stars =
    service === "hotels" && /^[1-5]$/.test(params.get("stars") ?? "")
      ? params.get("stars")!
      : "";
  const rawSort = params.get("sort");
  const validSort = SORT_OPTIONS.some((opt) => opt.value === rawSort) ? rawSort! : "";
  const sort = validSort || "recommended";
  const rawPage = Number(params.get("page"));
  const page =
    Number.isInteger(rawPage) && rawPage > 0 && rawPage <= 100000 ? rawPage : 1;
  const query = new URLSearchParams({ limit: "4", page: String(page), sort });
  if (region) query.set("region", region);
  if (search) query.set("search", search);
  if (stars) query.set("stars", stars);
  const showResults = Boolean(
    region || search || stars || params.has("page") || params.has("submitted") || params.has("sort"),
  );
  const endpoint = `/api/${service}?${query}`;
  const [state, setState] = useState<{
    endpoint: string;
    result?: Result;
    error?: string;
  }>({ endpoint: "" });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const hit = catalogCache.get(endpoint);
    if (!showResults || (hit && Date.now() < hit.freshUntil)) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        const body = await response.json();
        if (!response.ok || !body.success)
          throw new Error("Không thể tải danh mục. Vui lòng thử lại.");
        if (!catalogCache.has(endpoint) && catalogCache.size >= 50) {
          const oldest = catalogCache.keys().next().value;
          if (oldest !== undefined) catalogCache.delete(oldest);
        }
        catalogCache.delete(endpoint);
        catalogCache.set(endpoint, {
          result: body,
          freshUntil: Date.now() + CATALOG_TTL_MS,
        });
        setState({ endpoint, result: body });
      } catch {
        if (!controller.signal.aborted && !catalogCache.has(endpoint))
          setState({
            endpoint,
            error:
              "Không thể tải danh mục. Vui lòng kiểm tra kết nối và thử lại.",
          });
      }
    }
    void load();
    return () => controller.abort();
  }, [endpoint, retry, showResults]);
  const cachedEntry = catalogCache.get(endpoint);
  const current =
    state.endpoint === endpoint
      ? state
      : cachedEntry
        ? { endpoint, result: cachedEntry.result }
        : null;
  const result = current?.result;
  const rawLoading = !current;
  const loading = useMinLoading(showResults && rawLoading);
  const availabilityQuery = new URLSearchParams();
  if (params.get("startDate")) {
    if (service === "hotels" && params.get("endDate")) {
      availabilityQuery.set("checkIn", params.get("startDate")!);
      availabilityQuery.set("checkOut", params.get("endDate")!);
      availabilityQuery.set("quantity", params.get("rooms") ?? "1");
      availabilityQuery.set("adults", params.get("adults") ?? "2");
      availabilityQuery.set("children", params.get("children") ?? "0");
    } else if (
      service === "restaurants" &&
      params.get("startTime") &&
      params.get("endTime")
    ) {
      availabilityQuery.set("date", params.get("startDate")!);
      availabilityQuery.set("startTime", params.get("startTime")!);
      availabilityQuery.set("endTime", params.get("endTime")!);
      availabilityQuery.set("guestCount", params.get("guestCount") ?? "2");
    } else if (service === "attractions") {
      availabilityQuery.set("date", params.get("startDate")!);
      availabilityQuery.set("quantity", params.get("quantity") ?? "1");
    }
  }
  const availability = useAvailability(
    result?.data.map((p) => p.id) ?? [],
    service,
    availabilityQuery.toString(),
    user?.id ?? null,
  );
  function pageHref(next: number) {
    const p = new URLSearchParams(params);
    p.set("service", service);
    p.set("page", String(next));
    return `/?${p}#catalog`;
  }
  return (
    <div className="container">
      <section
        className="search-panel"
        id="search"
        aria-label="Tìm kiếm địa điểm"
      >
        <div className="service-tabs" aria-label="Chọn dịch vụ">
          {services.map(({ id, label, icon }) => (
            <Link
              key={id}
              href={`/?${new URLSearchParams({ ...Object.fromEntries(params), service: id, page: "1" })}#search`}
              aria-current={service === id ? "page" : undefined}
              scroll={false}
            >
              <Icon name={icon} size={22} />
              {label}
            </Link>
          ))}
        </div>
        <SearchForm
          key={`${service}:${draftQuery}`}
          service={service}
          initialRegion={region}
          initialStars={stars}
          initialSort={validSort}
          draft={drafts[draftKey] ?? {}}
          onDraft={(value) =>
            setDrafts((previous) => ({ ...previous, [draftKey]: value }))
          }
        />
        <div className="search-caption">
          <span>Tìm nhanh:</span>
          {["Huế", "Đà Nẵng", "Đà Lạt"].map((city) => (
            <Link
              key={city}
              href={`/?service=${service}&region=${encodeURIComponent(city)}${validSort ? `&sort=${validSort}` : ""}#catalog`}
            >
              {city}
            </Link>
          ))}
          {user ? (
            <span
              className="catalog-notice member-voucher-badge"
              title="Mặc định giảm 5% cho tất cả dịch vụ khi đăng nhập"
            >
              <span className="member-voucher-text">Giảm Giá 5%</span>
              <span className="member-voucher-divider" aria-hidden="true" />
              <span className="member-voucher-icon" aria-hidden="true">
                <Icon
                  name={services.find((x) => x.id === service)?.icon ?? "booking"}
                  size={16}
                />
              </span>
            </span>
          ) : (
            <button
              type="button"
              className="catalog-notice catalog-auth-shortcut"
              onClick={() =>
                window.dispatchEvent(new CustomEvent("tripmate:open-auth"))
              }
            >
              <Icon name="account" size={16} aria-hidden="true" />
              <span>Đăng nhập hoặc đăng ký để nhận ưu đãi độc quyền</span>
              <Icon name="forward" size={16} aria-hidden="true" />
            </button>
          )}
        </div>
        <noscript>
          <p>Bật JavaScript để tải danh mục và sử dụng tìm kiếm.</p>
        </noscript>
      </section>
      {children}
      {showResults && (
        <section
          className="catalog-section"
          id="catalog"
          aria-labelledby="catalog-title"
          aria-busy={loading}
        >
          <div className="section-heading">
            <div>
              <h2 id="catalog-title">
                {region ? `Khám phá ${region}` : "Tìm một nơi để bắt đầu"}
              </h2>
              <p>
                {services.find((x) => x.id === service)?.label} cho hành trình
                tiếp theo của bạn.
              </p>
            </div>
            <div className="catalog-heading-controls">
              <div className="catalog-sort-control">
                <label htmlFor="catalog-sort">Sắp xếp theo</label>
                <select
                  id="catalog-sort"
                  name="sort"
                  value={sort}
                  disabled={loading}
                  onChange={(e) => {
                    const nextSort = e.target.value;
                    const nextParams = new URLSearchParams(params);
                    nextParams.set("service", service);
                    nextParams.set("sort", nextSort);
                    nextParams.set("page", "1");
                    router.push(`/?${nextParams}#catalog`, { scroll: false });
                  }}
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <span className="result-count" role="status">
                {loading
                  ? "Đang tìm địa điểm…"
                  : result
                    ? `${result.pagination.total.toLocaleString("vi-VN")} địa điểm${stars ? ` · ${stars} sao` : ""}`
                    : "Danh mục tạm gián đoạn"}
              </span>
            </div>
          </div>
          {loading ? (
            <div className="tm-catalog-loading">
              <CatLoader label="Đang tìm địa điểm phù hợp…" />
              <span className="skeleton-card sr-only" aria-hidden="true" />
            </div>
          ) : current?.error ? (
            <div className="empty-state" role="alert">
              <Icon name="retry" aria-hidden="true" />
              <h3>Chưa tải được địa điểm</h3>
              <p>{current.error}</p>
              <button
                className="button secondary"
                onClick={() => {
                  catalogCache.delete(endpoint);
                  setState({ endpoint: "" });
                  setRetry((n) => n + 1);
                }}
              >
                Thử lại
              </button>
            </div>
          ) : result && result.data.length > 0 ? (
            <div className="place-grid">
              {result.data.map((place) => (
                <PlaceCard
                  key={place.id}
                  place={place}
                  service={service}
                  detailHref={`/services/${service}/${place.id}?${params.toString()}`}
                  extraContent={
                    <Availability
                      service={service}
                      enabled={!!availabilityQuery.size}
                      state={availability[place.id]}
                    />
                  }
                />
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <Icon name="search" aria-hidden="true" />
              <h3>Chưa tìm thấy địa điểm</h3>
              <p>Thử tên ngắn hơn, có dấu tiếng Việt hoặc chọn khu vực khác.</p>
              <Link
                className="button secondary"
                href={`/?service=${service}#catalog`}
              >
                Xóa bộ lọc
              </Link>
            </div>
          )}
          {result && result.pagination.totalPages > 1 ? (
            <nav className="pagination" aria-label="Trang kết quả">
              {page > 1 ? (
                <Link className="page-nav-btn" href={pageHref(page - 1)}>
                  <Icon name="previous" size={16} aria-hidden="true" />
                  <span>Trước</span>
                </Link>
              ) : (
                <span className="page-nav-btn is-disabled" aria-disabled="true">
                  <Icon name="previous" size={16} aria-hidden="true" />
                  <span>Trước</span>
                </span>
              )}

              <div className="page-numbers">
                {paginationItems(page, result.pagination.totalPages).map((item, idx) =>
                  item === "ellipsis" ? (
                    <span
                      key={`ellipsis-${idx}`}
                      className="page-ellipsis"
                      aria-hidden="true"
                    >
                      …
                    </span>
                  ) : item === page ? (
                    <span
                      key={item}
                      className="page-num-btn is-active"
                      aria-current="page"
                    >
                      {item}
                    </span>
                  ) : (
                    <Link
                      key={item}
                      className="page-num-btn"
                      href={pageHref(item)}
                      aria-label={`Trang ${item}`}
                    >
                      {item}
                    </Link>
                  ),
                )}
              </div>

              {page < result.pagination.totalPages ? (
                <Link className="page-nav-btn" href={pageHref(page + 1)}>
                  <span>Sau</span>
                  <Icon name="next" size={16} aria-hidden="true" />
                </Link>
              ) : (
                <span className="page-nav-btn is-disabled" aria-disabled="true">
                  <span>Sau</span>
                  <Icon name="next" size={16} aria-hidden="true" />
                </span>
              )}
            </nav>
          ) : null}
        </section>
      )}
    </div>
  );
}
