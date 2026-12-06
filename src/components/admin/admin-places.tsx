"use client";

import { useEffect, useState } from "react";
import { api, apiPage, messageOf, peekApiPage } from "@/lib/client-api";
import { bookingMoney } from "@/lib/booking-display";
import { Icon } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";

type PlaceKind = "HOTEL" | "RESTAURANT" | "ATTRACTION";
type Meta = {
  destinations: { id: number; name: string }[];
  attractionCategories: { id: number; name: string }[];
};
export type AdminPlaceRow = {
  id: number;
  kind: PlaceKind;
  name: string;
  destination_id: number | null;
  description: string | null;
  address_full: string | null;
  city_raw: string | null;
  province_raw: string | null;
  district_raw: string | null;
  latitude: string | null;
  longitude: string | null;
  website: string | null;
  opening_hours: string | null;
  destinations: { id: number; name: string } | null;
  hotel_details: { star_rating: number | null; total_room_count: number | null; floor_count: number | null } | null;
  restaurant_details: { cuisine_text: string | null; average_cost_per_person: string | null; currency: string | null } | null;
  attraction_details: { category_id: number; ticket_price: string | null; currency: string | null; price_is_demo: boolean; attraction_categories: { id: number; name: string } } | null;
};

const kindLabels: Record<PlaceKind, string> = {
  HOTEL: "Khách sạn",
  RESTAURANT: "Nhà hàng",
  ATTRACTION: "Điểm tham quan",
};

type FormState = {
  id?: number;
  kind: PlaceKind;
  name: string;
  destinationId: string;
  addressFull: string;
  cityRaw: string;
  provinceRaw: string;
  districtRaw: string;
  description: string;
  website: string;
  openingHours: string;
  latitude: string;
  longitude: string;
  starRating: string;
  totalRoomCount: string;
  floorCount: string;
  cuisineText: string;
  averageCostPerPerson: string;
  categoryId: string;
  ticketPrice: string;
};

const emptyForm = (defaultCategoryId = ""): FormState => ({
  kind: "HOTEL",
  name: "",
  destinationId: "",
  addressFull: "",
  cityRaw: "",
  provinceRaw: "",
  districtRaw: "",
  description: "",
  website: "",
  openingHours: "",
  latitude: "",
  longitude: "",
  starRating: "",
  totalRoomCount: "",
  floorCount: "",
  cuisineText: "",
  averageCostPerPerson: "",
  categoryId: defaultCategoryId,
  ticketPrice: "",
});

function toFormState(place: AdminPlaceRow, defaultCategoryId: string): FormState {
  return {
    id: place.id,
    kind: place.kind,
    name: place.name,
    destinationId: place.destination_id ? String(place.destination_id) : "",
    addressFull: place.address_full ?? "",
    cityRaw: place.city_raw ?? "",
    provinceRaw: place.province_raw ?? "",
    districtRaw: place.district_raw ?? "",
    description: place.description ?? "",
    website: place.website ?? "",
    openingHours: place.opening_hours ?? "",
    latitude: place.latitude ?? "",
    longitude: place.longitude ?? "",
    starRating: place.hotel_details?.star_rating != null ? String(place.hotel_details.star_rating) : "",
    totalRoomCount: place.hotel_details?.total_room_count != null ? String(place.hotel_details.total_room_count) : "",
    floorCount: place.hotel_details?.floor_count != null ? String(place.hotel_details.floor_count) : "",
    cuisineText: place.restaurant_details?.cuisine_text ?? "",
    averageCostPerPerson: place.restaurant_details?.average_cost_per_person ?? "",
    categoryId: place.attraction_details?.category_id ? String(place.attraction_details.category_id) : defaultCategoryId,
    ticketPrice: place.attraction_details?.ticket_price ?? "",
  };
}

export function AdminPlacesPanel({
  onManageService,
}: {
  onManageService: (place: AdminPlaceRow) => void;
}) {
  const [meta, setMeta] = useState<Meta>({ destinations: [], attractionCategories: [] });
  const [kindFilter, setKindFilter] = useState<"" | PlaceKind>("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const initialList = peekApiPage<AdminPlaceRow>("/api/admin/places?page=1&limit=10");
  const [rows, setRows] = useState<AdminPlaceRow[]>(initialList?.data ?? []);
  const [totalPages, setTotalPages] = useState(initialList?.pagination.totalPages ?? 1);
  const [total, setTotal] = useState(initialList?.pagination.total ?? 0);
  const [loading, setLoading] = useState(!initialList);
  const showLoading = useMinLoading(loading);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState<FormState | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    api<Meta>("/api/admin/places/meta", { signal: controller.signal })
      .then(setMeta)
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), limit: "10" });
    if (kindFilter) params.set("kind", kindFilter);
    if (search) params.set("search", search);
    apiPage<AdminPlaceRow>(`/api/admin/places?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setRows(res.data);
        setTotalPages(Math.max(1, res.pagination.totalPages));
        setTotal(res.pagination.total);
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [kindFilter, search, page, reload]);

  const defaultCatId = meta.attractionCategories[0] ? String(meta.attractionCategories[0].id) : "";

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const toInt = (val: string) => (val.trim() === "" ? null : Number(val));
      const toNum = (val: string) => (val.trim() === "" ? null : Number(val));
      const toStr = (val: string) => (val.trim() === "" ? null : val.trim());
      const payload = {
        kind: form.kind,
        name: form.name.trim(),
        destinationId: toInt(form.destinationId),
        addressFull: toStr(form.addressFull),
        cityRaw: toStr(form.cityRaw),
        provinceRaw: toStr(form.provinceRaw),
        districtRaw: toStr(form.districtRaw),
        description: toStr(form.description),
        website: toStr(form.website),
        openingHours: toStr(form.openingHours),
        latitude: toNum(form.latitude),
        longitude: toNum(form.longitude),
        ...(form.kind === "HOTEL"
          ? {
              starRating: toInt(form.starRating),
              totalRoomCount: toInt(form.totalRoomCount),
              floorCount: toInt(form.floorCount),
            }
          : form.kind === "RESTAURANT"
            ? {
                cuisineText: toStr(form.cuisineText),
                averageCostPerPerson: toStr(form.averageCostPerPerson),
              }
            : {
                categoryId: toInt(form.categoryId),
                ticketPrice: toStr(form.ticketPrice),
              }),
      };
      if (form.id) {
        await api(`/api/admin/places/${form.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        setNotice(`Đã cập nhật địa điểm #${form.id}.`);
      } else {
        const created = await api<AdminPlaceRow>("/api/admin/places", { method: "POST", body: JSON.stringify(payload) });
        setNotice(`Đã tạo địa điểm mới #${created.id}: ${created.name}.`);
      }
      setForm(null);
      setReload((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function removePlace(place: AdminPlaceRow) {
    if (busy || !window.confirm(`Xóa địa điểm "${place.name}" (#${place.id})?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/places/${place.id}`, { method: "DELETE" });
      setNotice(`Đã xóa địa điểm #${place.id}.`);
      setReload((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-section" aria-label="Quản lý địa điểm">
      <div className="admin-section-header">
        <p className="booking-meta">Tổng cộng {total} địa điểm trong hệ thống.</p>
        <button
          type="button"
          className="button primary"
          onClick={() => {
            setError("");
            setNotice("");
            setForm(emptyForm(defaultCatId));
          }}
        >
          Thêm địa điểm
        </button>
      </div>

      {notice && <p className="booking-notice" role="status">{notice}</p>}
      {error && <p className="booking-error" role="alert">{error}</p>}

      {form && (
        <form className="booking-card admin-form" onSubmit={submitForm}>
          <div className="admin-section-header">
            <h3>{form.id ? `Sửa địa điểm #${form.id}` : "Thêm địa điểm mới"}</h3>
            <button type="button" className="button secondary" onClick={() => setForm(null)}>
              Hủy
            </button>
          </div>
          <div className="admin-form-grid">
            <label>
              Loại dịch vụ
              <select
                value={form.kind}
                disabled={!!form.id}
                onChange={(e) => setForm({ ...form, kind: e.target.value as PlaceKind })}
              >
                <option value="HOTEL">Khách sạn</option>
                <option value="RESTAURANT">Nhà hàng</option>
                <option value="ATTRACTION">Điểm tham quan</option>
              </select>
            </label>
            <label>
              Tên địa điểm *
              <input
                required
                maxLength={255}
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
              />
            </label>
            <label>
              Điểm đến
              <select
                value={form.destinationId}
                onChange={(e) => setForm({ ...form, destinationId: e.target.value })}
              >
                <option value="">Chưa phân loại</option>
                {meta.destinations.map((d) => (
                  <option key={d.id} value={d.id}>{d.name}</option>
                ))}
              </select>
            </label>
            <label>
              Địa chỉ đầy đủ
              <input
                maxLength={1000}
                value={form.addressFull}
                onChange={(e) => setForm({ ...form, addressFull: e.target.value })}
              />
            </label>
            <label>
              Thành phố
              <input maxLength={255} value={form.cityRaw} onChange={(e) => setForm({ ...form, cityRaw: e.target.value })} />
            </label>
            <label>
              Tỉnh / Thành
              <input maxLength={255} value={form.provinceRaw} onChange={(e) => setForm({ ...form, provinceRaw: e.target.value })} />
            </label>
            <label>
              Quận / Huyện
              <input maxLength={255} value={form.districtRaw} onChange={(e) => setForm({ ...form, districtRaw: e.target.value })} />
            </label>
            <label>
              Website (https://...)
              <input type="url" maxLength={2048} value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            </label>
            <label>
              Giờ mở cửa (văn bản)
              <input maxLength={1000} value={form.openingHours} onChange={(e) => setForm({ ...form, openingHours: e.target.value })} />
            </label>
            <label>
              Vĩ độ (Latitude)
              <input type="number" step="any" min={-90} max={90} value={form.latitude} onChange={(e) => setForm({ ...form, latitude: e.target.value })} />
            </label>
            <label>
              Kinh độ (Longitude)
              <input type="number" step="any" min={-180} max={180} value={form.longitude} onChange={(e) => setForm({ ...form, longitude: e.target.value })} />
            </label>

            {form.kind === "HOTEL" && (
              <>
                <label>
                  Hạng sao (0–5)
                  <input type="number" min={0} max={5} value={form.starRating} onChange={(e) => setForm({ ...form, starRating: e.target.value })} />
                </label>
                <label>
                  Tổng số phòng (tham khảo)
                  <input type="number" min={1} value={form.totalRoomCount} onChange={(e) => setForm({ ...form, totalRoomCount: e.target.value })} />
                </label>
                <label>
                  Số tầng
                  <input type="number" min={1} value={form.floorCount} onChange={(e) => setForm({ ...form, floorCount: e.target.value })} />
                </label>
              </>
            )}
            {form.kind === "RESTAURANT" && (
              <>
                <label>
                  Phong cách ẩm thực
                  <input maxLength={255} value={form.cuisineText} onChange={(e) => setForm({ ...form, cuisineText: e.target.value })} />
                </label>
                <label>
                  Chi phí TB / người (VND)
                  <input value={form.averageCostPerPerson} placeholder="Ví dụ: 250000" onChange={(e) => setForm({ ...form, averageCostPerPerson: e.target.value })} />
                </label>
              </>
            )}
            {form.kind === "ATTRACTION" && (
              <>
                <label>
                  Danh mục điểm tham quan *
                  <select required value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                    <option value="" disabled>Chọn danh mục</option>
                    {meta.attractionCategories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  Giá vé tham khảo V1 (VND)
                  <input value={form.ticketPrice} placeholder="Ví dụ: 100000" onChange={(e) => setForm({ ...form, ticketPrice: e.target.value })} />
                </label>
              </>
            )}
          </div>
          <label className="admin-full-field">
            Mô tả
            <textarea rows={3} maxLength={5000} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          </label>
          <div className="booking-actions">
            <button type="submit" className="button primary" disabled={busy}>
              {busy ? "Đang lưu…" : form.id ? "Lưu thay đổi" : "Tạo địa điểm"}
            </button>
          </div>
        </form>
      )}

      <form
        className="admin-toolbar"
        onSubmit={(e) => {
          e.preventDefault();
          setPage(1);
          setLoading(true);
          setSearch(searchInput.trim());
        }}
      >
        <label>
          Loại
          <select
            value={kindFilter}
            onChange={(e) => {
              setPage(1);
              setLoading(true);
              setKindFilter(e.target.value as "" | PlaceKind);
            }}
          >
            <option value="">Tất cả loại</option>
            <option value="HOTEL">Khách sạn</option>
            <option value="RESTAURANT">Nhà hàng</option>
            <option value="ATTRACTION">Điểm tham quan</option>
          </select>
        </label>
        <label className="admin-search-field">
          Tìm theo tên
          <input
            value={searchInput}
            placeholder="Nhập tên địa điểm…"
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </label>
        <button type="submit" className="button secondary">
          <Icon name="search" size={18} /> Tìm kiếm
        </button>
      </form>

      {showLoading ? (
        <CatLoader label="Đang tải danh sách địa điểm…" />
      ) : !rows.length ? (
        <p>Không có địa điểm phù hợp.</p>
      ) : (
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>ID</th>
                <th>Tên địa điểm</th>
                <th>Loại</th>
                <th>Điểm đến / Khu vực</th>
                <th>Thông tin chi tiết</th>
                <th>Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((place) => (
                <tr key={place.id}>
                  <td>#{place.id}</td>
                  <td>
                    <strong>{place.name}</strong>
                    {place.address_full && <div className="booking-meta">{place.address_full}</div>}
                  </td>
                  <td>{kindLabels[place.kind]}</td>
                  <td>{place.destinations?.name ?? (place.city_raw || place.province_raw || "—")}</td>
                  <td>
                    {place.kind === "HOTEL" && (place.hotel_details?.star_rating != null ? `${place.hotel_details.star_rating} sao` : "—")}
                    {place.kind === "RESTAURANT" && (place.restaurant_details?.average_cost_per_person ? bookingMoney(place.restaurant_details.average_cost_per_person) : place.restaurant_details?.cuisine_text || "—")}
                    {place.kind === "ATTRACTION" && (place.attraction_details?.attraction_categories?.name || "—")}
                  </td>
                  <td>
                    <div className="admin-row-actions">
                      <button type="button" className="button secondary" onClick={() => onManageService(place)}>
                        Quản lý dịch vụ
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        aria-label={`Sửa ${place.name}`}
                        onClick={() => {
                          setError("");
                          setNotice("");
                          setForm(toFormState(place, defaultCatId));
                        }}
                      >
                        <Icon name="edit" size={16} /> Sửa
                      </button>
                      <button
                        type="button"
                        className="button secondary"
                        aria-label={`Xóa ${place.name}`}
                        disabled={busy}
                        onClick={() => removePlace(place)}
                      >
                        <Icon name="delete" size={16} /> Xóa
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {totalPages > 1 && (
        <nav className="pagination" aria-label="Phân trang địa điểm">
          <button type="button" className="button secondary" disabled={page <= 1} onClick={() => { setLoading(true); setPage(page - 1); }}>
            Trang trước
          </button>
          <span>Trang {page} / {totalPages}</span>
          <button type="button" className="button secondary" disabled={page >= totalPages} onClick={() => { setLoading(true); setPage(page + 1); }}>
            Trang sau
          </button>
        </nav>
      )}
    </section>
  );
}

