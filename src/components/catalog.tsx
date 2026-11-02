"use client";
import Image from "next/image";
import Link from "next/link";
import { useSearchParams, useRouter } from "next/navigation";
import { useEffect, useState, type ReactNode, type FormEvent } from "react";
import {
  CalendarDays,
  BedDouble,
  Utensils,
  Compass,
  Search,
  MapPin,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ImageOff,
  RefreshCw,
} from "lucide-react";
const services = [
  { id: "hotels", label: "Khách sạn", icon: BedDouble },
  { id: "restaurants", label: "Nhà hàng", icon: Utensils },
  { id: "attractions", label: "Điểm tham quan", icon: Compass },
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
          <ImageOff aria-hidden="true" />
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
}: {
  service: string;
  initialRegion: string;
  initialStars: string;
}) {
  const router = useRouter();
  const dates = useSearchParams();
  const [startDate, setStartDate] = useState(dates.get("startDate") ?? "");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const params = new URLSearchParams({ service, submitted: "1" });
    for (const name of ["region", "stars", "startDate", "endDate"]) {
      const value = String(form.get(name) ?? "").trim();
      if (value) params.set(name, value);
    }
    const start = String(form.get("startDate") ?? "");
    const end = String(form.get("endDate") ?? "");
    if (
      service === "hotels" &&
      ((start && !end) || (!start && end) || (start && end <= start))
    ) {
      event.currentTarget
        .querySelector<HTMLInputElement>("[name=endDate]")
        ?.reportValidity();
      return;
    }
    router.push(`/?${params}#catalog`, { scroll: false });
    document.getElementById("catalog")?.scrollIntoView({ block: "start" });
  }
  return (
    <form className="search-form" onSubmit={submit} action="/">
      <input type="hidden" name="service" value={service} />
      <label className="search-field destination-field">
        <span>
          <MapPin size={17} aria-hidden="true" /> Bạn muốn đi đâu?
        </span>
        <input
          name="region"
          defaultValue={initialRegion}
          placeholder="Thành phố, khu vực…"
          autoComplete="off"
          maxLength={255}
          list="regions"
        />
      </label>
      <datalist id="regions">
        {["Huế", "Đà Nẵng", "Quảng Ninh", "Đà Lạt", "Hà Nội", "Phú Quốc"].map(
          (x) => (
            <option key={x} value={x} />
          ),
        )}
      </datalist>
      <div className="search-dates">
        <label className="search-field">
          <span>
            <CalendarDays size={17} aria-hidden="true" />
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
              defaultValue={dates.get("endDate") ?? ""}
            />
          </label>
        )}
      </div>
      {service === "hotels" ? (
        <label className="search-field star-field">
          <span>Hạng khách sạn</span>
          <select name="stars" defaultValue={initialStars}>
            <option value="">Tất cả hạng sao</option>
            {[5, 4, 3, 2, 1].map((n) => (
              <option key={n} value={n}>
                {n} sao
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <button className="button primary search-button" type="submit">
        <Search size={21} aria-hidden="true" />
        Tìm kiếm
      </button>
    </form>
  );
}
export function Catalog({ children }: { children: ReactNode }) {
  const params = useSearchParams();
  const service =
    services.find((x) => x.id === params.get("service"))?.id ?? "hotels";
  const region = (params.get("region") ?? "").slice(0, 255);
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
          {services.map(({ id, label, icon: Icon }) => (
            <Link
              key={id}
              href={`/?service=${id}${region ? `&region=${encodeURIComponent(region)}` : ""}#search`}
              aria-current={service === id ? "page" : undefined}
              scroll={false}
            >
              <Icon size={21} aria-hidden="true" />
              {label}
            </Link>
          ))}
        </div>
        <SearchForm
          key={`${service}:${region}:${search}:${stars}:${params.get("startDate")}:${params.get("endDate")}`}
          service={service}
          initialRegion={region}
          initialStars={stars}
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
            Tìm địa điểm · Chưa kiểm tra tình trạng còn chỗ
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
              Thay đổi tìm kiếm <ArrowRight size={18} aria-hidden="true" />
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
              <RefreshCw aria-hidden="true" />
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
                    <h3>{place.name}</h3>
                    <p className="place-address">
                      <MapPin size={15} aria-hidden="true" />
                      {place.address_full ?? "Địa chỉ đang được cập nhật"}
                    </p>
                  </div>
                </article>
              ))}
            </div>
          ) : (
            <div className="empty-state">
              <Search aria-hidden="true" />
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
                  <ChevronLeft size={18} aria-hidden="true" />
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
                  <ChevronRight size={18} aria-hidden="true" />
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
