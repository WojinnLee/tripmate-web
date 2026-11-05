"use client";
import Image from "next/image";
import { todayVN } from "@/lib/client-api";
import { Availability, useAvailability } from "./availability";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import {
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type FormEvent,
} from "react";
import { DestinationChoice, StarChoice } from "./search-choices";
import { Icon } from "@/components/ui/icon";
const services = [
  { id: "hotels", label: "Khách sạn", icon: "hotel" },
  { id: "restaurants", label: "Nhà hàng", icon: "restaurant" },
  { id: "attractions", label: "Điểm tham quan", icon: "place" },
] as const;
type Place = {
  id: number;
  name: string;
  thumbnail: string | null;
  city_raw: string | null;
  address_full: string | null;
  source_url: string | null;
  destinations: { name: string } | null;
  hotel_details?: { star_rating: number | null } | null;
};
type Result = {
  data: Place[];
  pagination: { total: number; totalPages: number; page: number };
};
function PlaceImage({ place }: { place: Place }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="place-image">
      {place.thumbnail && !failed ? (
        <Image
          src={place.thumbnail}
          alt={place.name}
          fill
          sizes="(max-width: 640px) 90vw, (max-width: 1100px) 45vw, 25vw"
          unoptimized
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="image-fallback">
          <Icon name="missingImage" aria-hidden="true" />
          Chưa có ảnh
        </span>
      )}
    </div>
  );
}
function SearchForm({
  service,
  initialRegion,
  initialStars,
  draft,
  onDraft,
}: {
  service: string;
  initialRegion: string;
  initialStars: string;
  draft: Record<string, string>;
  onDraft: (value: Record<string, string>) => void;
}) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  function updateChoice(name: string, value: string) {
    const values = formRef.current
      ? Object.fromEntries(
          [...new FormData(formRef.current)].map(([k, v]) => [k, String(v)]),
        )
      : draft;
    onDraft({ ...values, [name]: value });
  }
  const dates = useSearchParams();
  const valueOf = (name: string) => draft[name] ?? dates.get(name);
  const [startDate, setStartDate] = useState(valueOf("startDate") ?? "");
  const [error, setError] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams({ service, submitted: "1" });
    for (const name of [
      "region",
      "search",
      "stars",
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
    const start = String(form.get("startDate") ?? "");
    const end = String(form.get("endDate") ?? "");
    if (
      service === "hotels" &&
      ((start && !end) || (!start && end) || (start && end <= start))
    ) {
      setError("Ngày trả phòng phải sau ngày nhận phòng.");
      return;
    }
    if (start < todayVN()) {
      setError("Không thể tìm ngày trong quá khứ.");
      return;
    }
    if (
      service === "hotels" &&
      (Date.parse(end) - Date.parse(start)) / 86400000 > 31
    ) {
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
      <DestinationChoice
        service={service}
        initialValue={draft.region ?? initialRegion}
        onValueChange={(value) => updateChoice("region", value)}
      />
      <div className="search-dates">
        <label className="search-field">
          <span>
            <Icon name="date" size={18} aria-hidden="true" />
            {service === "hotels"
              ? "Nhận phòng"
              : service === "restaurants"
                ? "Ngày dùng bữa"
                : "Ngày tham quan"}
          </span>
          <input
            type="date"
            name="startDate"
            aria-label={service === "hotels" ? "Ngày nhận phòng" : "Ngày đi"}
            min={todayVN()}
            value={startDate}
            required
            onChange={(e) => setStartDate(e.target.value)}
          />
        </label>
        {service === "hotels" && (
          <label className="search-field">
            <span>Trả phòng</span>
            <input
              type="date"
              name="endDate"
              aria-label="Ngày trả phòng"
              required
              min={
                startDate
                  ? new Date(Date.parse(startDate) + 86400000)
                      .toISOString()
                      .slice(0, 10)
                  : undefined
              }
              defaultValue={valueOf("endDate") ?? ""}
            />
          </label>
        )}
      </div>
      {service === "hotels" && (
        <StarChoice
          initialValue={draft.stars ?? initialStars}
          onValueChange={(value) => updateChoice("stars", value)}
        />
      )}
      <div className="search-party">
        {(service === "hotels"
          ? [
              ["rooms", "Số phòng", 1, 100, 1],
              ["adults", "Người lớn", 1, 1000, 2],
              ["children", "Trẻ em", 0, 1000, 0],
            ]
          : service === "restaurants"
            ? [["guestCount", "Số khách", 1, 1000, 2]]
            : [["quantity", "Số vé", 1, 1000, 1]]
        ).map(([name, label, min, max, value]) => (
          <label className="search-field" key={name}>
            <span>{label}</span>
            <input
              type="number"
              name={String(name)}
              min={Number(min)}
              max={Number(max)}
              step={1}
              required
              defaultValue={valueOf(String(name)) ?? value}
            />
          </label>
        ))}
        {service === "restaurants" &&
          ["startTime", "endTime"].map((name, i) => (
            <label className="search-field" key={name}>
              <span>{i ? "Giờ kết thúc" : "Giờ bắt đầu"}</span>
              <input
                type="time"
                name={name}
                required
                defaultValue={valueOf(name) ?? (i ? "13:00" : "12:00")}
              />
            </label>
          ))}
      </div>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <button className="button primary search-button" type="submit">
        <Icon name="search" size={18} aria-hidden="true" />
        Tìm kiếm
      </button>
    </form>
  );
}
export function Catalog({ children }: { children: ReactNode }) {
  const params = useSearchParams();
  const [drafts, setDrafts] = useState<Record<string, Record<string, string>>>(
    {},
  );
  const service =
    services.find((x) => x.id === params.get("service"))?.id ?? "hotels";
  const region = (params.get("region") ?? "").slice(0, 255);
  const draftQuery = new URLSearchParams(params);
  for (const key of ["service", "page", "submitted"]) draftQuery.delete(key);
  draftQuery.sort();
  const draftKey = `${service}:${draftQuery}`;
  const search = (params.get("search") ?? "").slice(0, 255);
  const stars =
    service === "hotels" && /^[1-5]$/.test(params.get("stars") ?? "")
      ? params.get("stars")!
      : "";
  const rawPage = Number(params.get("page"));
  const page =
    Number.isInteger(rawPage) && rawPage > 0 && rawPage <= 100000 ? rawPage : 1;
  const query = new URLSearchParams({ limit: "4", page: String(page) });
  if (region) query.set("region", region);
  if (search) query.set("search", search);
  if (stars) query.set("stars", stars);
  const showResults = Boolean(
    region || search || stars || params.has("page") || params.has("submitted"),
  );
  const endpoint = `/api/${service}?${query}`;
  const [state, setState] = useState<{
    endpoint: string;
    result?: Result;
    error?: string;
  }>({ endpoint: "" });
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!showResults) return;
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(endpoint, { signal: controller.signal });
        const body = await response.json();
        if (!response.ok || !body.success)
          throw new Error("Không thể tải danh mục. Vui lòng thử lại.");
        setState({ endpoint, result: body });
      } catch {
        if (!controller.signal.aborted)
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
  const current = state.endpoint === endpoint ? state : null;
  const result = current?.result;
  const loading = !current;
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
          key={`${service}:${region}:${search}:${stars}:${params.get("startDate")}:${params.get("endDate")}`}
          service={service}
          initialRegion={region}
          initialStars={stars}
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
              href={`/?service=${service}&region=${encodeURIComponent(city)}#catalog`}
            >
              {city}
            </Link>
          ))}
          <span className="catalog-notice">
            Kiểm tra còn chỗ theo ngày · Chưa giữ chỗ
          </span>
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
            <a href="#search" className="text-link">
              Thay đổi tìm kiếm{" "}
              <Icon name="forward" size={18} aria-hidden="true" />
            </a>
          </div>
          <div className="catalog-toolbar">
            <div className="filter-links">
              {services.map(({ id, label }) => (
                <Link
                  key={id}
                  href={`/?service=${id}${region ? `&region=${encodeURIComponent(region)}` : ""}#catalog`}
                  aria-current={service === id ? "page" : undefined}
                  scroll={false}
                >
                  {label}
                </Link>
              ))}
            </div>
            <span className="result-count" role="status">
              {loading
                ? "Đang tìm địa điểm…"
                : result
                  ? `${result.pagination.total.toLocaleString("vi-VN")} địa điểm${stars ? ` · ${stars} sao` : ""}`
                  : "Danh mục tạm gián đoạn"}
            </span>
          </div>
          {loading ? (
            <div className="place-grid" aria-hidden="true">
              {[0, 1, 2, 3].map((n) => (
                <div className="skeleton-card" key={n}>
                  <div />
                  <span />
                  <span />
                </div>
              ))}
            </div>
          ) : current?.error ? (
            <div className="empty-state" role="alert">
              <Icon name="retry" aria-hidden="true" />
              <h3>Chưa tải được địa điểm</h3>
              <p>{current.error}</p>
              <button
                className="button secondary"
                onClick={() => {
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
                <article className="place-card" key={place.id}>
                  <PlaceImage place={place} />
                  <div className="place-body">
                    <div className="place-meta">
                      <span>
                        {place.destinations?.name ??
                          place.city_raw ??
                          "Việt Nam"}
                      </span>
                      {place.hotel_details?.star_rating ? (
                        <span>{place.hotel_details.star_rating} sao</span>
                      ) : null}
                    </div>
                    <h3><Link href={`/services/${service}/${place.id}?${params.toString()}`}>{place.name}</Link></h3>
                    <Availability
                      service={service}
                      enabled={!!availabilityQuery.size}
                      state={availability[place.id]}
                    />
                    <p className="place-address">
                      <Icon name="place" size={18} aria-hidden="true" />
                      {place.address_full ?? "Địa chỉ đang được cập nhật"}
                    </p>
                    <Link className="button secondary service-detail-link" href={`/services/${service}/${place.id}?${params.toString()}`}>Xem chi tiết và đặt</Link>
                  </div>
                </article>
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
                <Link className="button secondary" href={pageHref(page - 1)}>
                  <Icon name="previous" size={18} aria-hidden="true" />
                  Trước
                </Link>
              ) : (
                <span />
              )}
              <span>
                Trang {page} / {result.pagination.totalPages}
              </span>
              {page < result.pagination.totalPages ? (
                <Link className="button secondary" href={pageHref(page + 1)}>
                  Tiếp
                  <Icon name="next" size={18} aria-hidden="true" />
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </section>
      )}
    </div>
  );
}
