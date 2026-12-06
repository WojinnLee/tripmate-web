"use client";

import { useEffect, useState } from "react";
import { api, apiPage, messageOf, todayVN } from "@/lib/client-api";
import { bookingDate, bookingMoney, bookingTime } from "@/lib/booking-display";
import { Icon } from "@/components/ui/icon";
import { CatLoader } from "@/components/ui/cat-loader";
import { useMinLoading } from "@/components/ui/min-loading";
import type { AdminPlaceRow } from "./admin-places";

type PlaceKind = "HOTEL" | "RESTAURANT" | "ATTRACTION";
type RoomTypeRow = {
  id: number;
  hotel_id: number;
  name: string;
  area_m2: string | null;
  max_adults: number | null;
  max_children: number | null;
  bed_type: string | null;
  view: string | null;
  reference_price: string | null;
  currency: string | null;
};
type RoomRateRow = { id: number; room_type_id: number; rate_date: string; price: string; currency: string };
type RoomInventoryRow = { id: number; room_type_id: number; inventory_date: string; total_rooms: number; reserved_rooms: number };
type TableRow = { id: number; restaurant_id: number; table_code: string; capacity: number; status: "ACTIVE" | "INACTIVE" };
type ScheduleRow = { id: number; restaurant_id: number; weekday: number; open_minute: number; close_minute: number; max_duration: number };
type TicketTypeRow = { id: number; attraction_id: number; name: string; description: string | null; price: string; currency: string; status: "ACTIVE" | "INACTIVE" };
type TicketInventoryRow = { id: number; ticket_type_id: number; inventory_date: string; total_quantity: number; reserved_quantity: number };

const weekdayLabels = ["Chủ nhật", "Thứ 2", "Thứ 3", "Thứ 4", "Thứ 5", "Thứ 6", "Thứ 7"];
const statusLabels: Record<"ACTIVE" | "INACTIVE", string> = { ACTIVE: "Đang mở", INACTIVE: "Ngưng hoạt động" };

function parseTimeToMinute(value: string): number {
  const [h, m] = value.split(":").map(Number);
  return h * 60 + m;
}

function PlacePicker({
  kind,
  selectedPlaceId,
  onSelect,
}: {
  kind: PlaceKind;
  selectedPlaceId: number | null;
  onSelect: (id: number | null) => void;
}) {
  const [search, setSearch] = useState("");
  const [places, setPlaces] = useState<AdminPlaceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ kind, page: "1", limit: "50" });
    if (search.trim()) params.set("search", search.trim());
    apiPage<AdminPlaceRow>(`/api/admin/places?${params.toString()}`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setPlaces(res.data);
        setError("");
        if (!selectedPlaceId && res.data.length) onSelect(res.data[0].id);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [kind, search, selectedPlaceId, onSelect]);

  const kindLabel = kind === "HOTEL" ? "khách sạn" : kind === "RESTAURANT" ? "nhà hàng" : "điểm tham quan";

  return (
    <div className="booking-card admin-picker">
      <div className="admin-form-grid">
        <label>
          Tìm {kindLabel}
          <input
            value={search}
            placeholder={`Nhập tên ${kindLabel}…`}
            onChange={(e) => {
              setLoading(true);
              setSearch(e.target.value);
            }}
          />
        </label>
        <label>
          Chọn {kindLabel} đang quản lý
          <select
            value={selectedPlaceId ?? ""}
            disabled={loading || !places.length}
            onChange={(e) => onSelect(e.target.value ? Number(e.target.value) : null)}
          >
            {!places.length && <option value="">Không có {kindLabel}</option>}
            {places.map((p) => (
              <option key={p.id} value={p.id}>
                #{p.id} — {p.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      {error && <p className="booking-error" role="alert">{error}</p>}
    </div>
  );
}

export function AdminHotelResources({
  selectedPlaceId,
  onSelectPlace,
}: {
  selectedPlaceId: number | null;
  onSelectPlace: (id: number | null) => void;
}) {
  const [rooms, setRooms] = useState<RoomTypeRow[]>([]);
  const [selectedRoomId, setSelectedRoomId] = useState<number | null>(null);
  const [rates, setRates] = useState<RoomRateRow[]>([]);
  const [inventory, setInventory] = useState<RoomInventoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const showLoading = useMinLoading(loading);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadRooms, setReloadRooms] = useState(0);
  const [reloadDetails, setReloadDetails] = useState(0);

  const [roomForm, setRoomForm] = useState<{
    id?: number;
    name: string;
    areaM2: string;
    maxAdults: string;
    maxChildren: string;
    bedType: string;
    view: string;
    referencePrice: string;
  } | null>(null);

  const [rateDate, setRateDate] = useState(todayVN());
  const [ratePrice, setRatePrice] = useState("1000000");
  const [invDate, setInvDate] = useState(todayVN());
  const [invTotal, setInvTotal] = useState("2");

  useEffect(() => {
    if (!selectedPlaceId) return;
    const controller = new AbortController();
    apiPage<RoomTypeRow>(`/api/admin/room-types?parentId=${selectedPlaceId}&limit=100`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setRooms(res.data);
        setSelectedRoomId((prev) => (prev && res.data.some((r) => r.id === prev) ? prev : res.data[0]?.id ?? null));
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selectedPlaceId, reloadRooms]);

  useEffect(() => {
    if (!selectedRoomId) return;
    const controller = new AbortController();
    Promise.all([
      apiPage<RoomRateRow>(`/api/admin/room-rates?parentId=${selectedRoomId}&limit=100`, { signal: controller.signal }),
      apiPage<RoomInventoryRow>(`/api/admin/room-inventory?parentId=${selectedRoomId}&limit=100`, { signal: controller.signal }),
    ])
      .then(([rRes, iRes]) => {
        if (controller.signal.aborted) return;
        setRates(rRes.data);
        setInventory(iRes.data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      });
    return () => controller.abort();
  }, [selectedRoomId, reloadDetails]);

  async function saveRoom(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlaceId || !roomForm || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        hotelId: selectedPlaceId,
        name: roomForm.name.trim(),
        areaM2: roomForm.areaM2.trim() ? Number(roomForm.areaM2) : null,
        maxAdults: roomForm.maxAdults.trim() ? Number(roomForm.maxAdults) : null,
        maxChildren: roomForm.maxChildren.trim() ? Number(roomForm.maxChildren) : null,
        bedType: roomForm.bedType.trim() || null,
        view: roomForm.view.trim() || null,
        referencePrice: roomForm.referencePrice.trim() || null,
        currency: "VND" as const,
      };
      if (roomForm.id) {
        await api(`/api/admin/room-types/${roomForm.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        setNotice(`Đã cập nhật loại phòng #${roomForm.id}.`);
      } else {
        const created = await api<RoomTypeRow>("/api/admin/room-types", { method: "POST", body: JSON.stringify(payload) });
        setNotice(`Đã tạo loại phòng mới #${created.id}: ${created.name}.`);
        setSelectedRoomId(created.id);
      }
      setRoomForm(null);
      setReloadRooms((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeRoom(room: RoomTypeRow) {
    if (busy || !window.confirm(`Xóa loại phòng "${room.name}"?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(`/api/admin/room-types/${room.id}`, { method: "DELETE" });
      setNotice(`Đã xóa loại phòng #${room.id}.`);
      setReloadRooms((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveRate(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRoomId || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/admin/room-rates", {
        method: "PUT",
        body: JSON.stringify({ roomTypeId: selectedRoomId, date: rateDate, price: ratePrice.trim(), currency: "VND" }),
      });
      setNotice(`Đã lưu giá phòng ngày ${bookingDate(rateDate)}.`);
      setReloadDetails((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveInventory(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedRoomId || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/admin/room-inventory", {
        method: "PUT",
        body: JSON.stringify({ roomTypeId: selectedRoomId, date: invDate, totalRooms: Number(invTotal) }),
      });
      setNotice(`Đã lưu tồn phòng ngày ${bookingDate(invDate)}.`);
      setReloadDetails((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteChild(path: string, label: string) {
    if (busy || !window.confirm(`Xóa ${label}?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, { method: "DELETE" });
      setNotice(`Đã xóa ${label}.`);
      setReloadDetails((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const selectedRoom = rooms.find((r) => r.id === selectedRoomId) ?? null;

  return (
    <section className="admin-section" aria-labelledby="admin-hotels-heading">
      <div className="admin-section-header">
        <div>
          <h2 id="admin-hotels-heading">Khách sạn: Loại phòng, Giá &amp; Tồn phòng</h2>
          <p className="booking-meta">Phòng chỉ mở bán khi đủ cả bảng giá và tồn phòng cho từng đêm lưu trú.</p>
        </div>
        {selectedPlaceId && (
          <button
            type="button"
            className="button primary"
            onClick={() => setRoomForm({ name: "", areaM2: "", maxAdults: "2", maxChildren: "1", bedType: "", view: "", referencePrice: "" })}
          >
            Thêm loại phòng
          </button>
        )}
      </div>

      <PlacePicker kind="HOTEL" selectedPlaceId={selectedPlaceId} onSelect={onSelectPlace} />

      {notice && <p className="booking-notice" role="status">{notice}</p>}
      {error && <p className="booking-error" role="alert">{error}</p>}

      {roomForm && (
        <form className="booking-card admin-form" onSubmit={saveRoom}>
          <div className="admin-section-header">
            <h3>{roomForm.id ? `Sửa loại phòng #${roomForm.id}` : "Thêm loại phòng mới"}</h3>
            <button type="button" className="button secondary" onClick={() => setRoomForm(null)}>Hủy</button>
          </div>
          <div className="admin-form-grid">
            <label>
              Tên loại phòng *
              <input required maxLength={255} value={roomForm.name} onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })} />
            </label>
            <label>
              Người lớn tối đa
              <input type="number" min={1} max={100} value={roomForm.maxAdults} onChange={(e) => setRoomForm({ ...roomForm, maxAdults: e.target.value })} />
            </label>
            <label>
              Trẻ em tối đa
              <input type="number" min={0} max={100} value={roomForm.maxChildren} onChange={(e) => setRoomForm({ ...roomForm, maxChildren: e.target.value })} />
            </label>
            <label>
              Diện tích (m²)
              <input type="number" step="0.1" min={1} value={roomForm.areaM2} onChange={(e) => setRoomForm({ ...roomForm, areaM2: e.target.value })} />
            </label>
            <label>
              Loại giường
              <input maxLength={255} value={roomForm.bedType} onChange={(e) => setRoomForm({ ...roomForm, bedType: e.target.value })} />
            </label>
            <label>
              Hướng phòng
              <input maxLength={255} value={roomForm.view} onChange={(e) => setRoomForm({ ...roomForm, view: e.target.value })} />
            </label>
            <label>
              Giá tham khảo (VND)
              <input value={roomForm.referencePrice} placeholder="Không dùng làm giá đặt" onChange={(e) => setRoomForm({ ...roomForm, referencePrice: e.target.value })} />
            </label>
          </div>
          <div className="booking-actions">
            <button type="submit" className="button primary" disabled={busy}>{busy ? "Đang lưu…" : "Lưu loại phòng"}</button>
          </div>
        </form>
      )}

      {selectedPlaceId && (
        <div className="booking-card">
          <h3>Danh sách loại phòng ({rooms.length})</h3>
          {showLoading ? (
            <CatLoader size={64} label="Đang tải loại phòng…" />
          ) : !rooms.length ? (
            <p className="booking-meta">Khách sạn này chưa có loại phòng nào.</p>
          ) : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead>
                  <tr>
                    <th>ID</th>
                    <th>Tên loại phòng</th>
                    <th>Sức chứa</th>
                    <th>Chi tiết</th>
                    <th>Thao tác</th>
                  </tr>
                </thead>
                <tbody>
                  {rooms.map((r) => (
                    <tr key={r.id} className={r.id === selectedRoomId ? "is-selected-row" : ""}>
                      <td>#{r.id}</td>
                      <td><strong>{r.name}</strong></td>
                      <td>{r.max_adults ?? "?"} người lớn · {r.max_children ?? 0} trẻ em</td>
                      <td>{[r.area_m2 ? `${r.area_m2} m²` : null, r.bed_type, r.view].filter(Boolean).join(" · ") || "—"}</td>
                      <td>
                        <div className="admin-row-actions">
                          <button type="button" className={`button ${r.id === selectedRoomId ? "primary" : "secondary"}`} onClick={() => setSelectedRoomId(r.id)}>
                            {r.id === selectedRoomId ? "Đang chọn" : "Chọn cấu hình"}
                          </button>
                          <button
                            type="button"
                            className="button secondary"
                            onClick={() => setRoomForm({
                              id: r.id,
                              name: r.name,
                              areaM2: r.area_m2 ?? "",
                              maxAdults: r.max_adults != null ? String(r.max_adults) : "",
                              maxChildren: r.max_children != null ? String(r.max_children) : "",
                              bedType: r.bed_type ?? "",
                              view: r.view ?? "",
                              referencePrice: r.reference_price ?? "",
                            })}
                          >
                            <Icon name="edit" size={16} /> Sửa
                          </button>
                          <button type="button" className="button secondary" disabled={busy} onClick={() => removeRoom(r)}>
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
        </div>
      )}

      {selectedRoom && (
        <div className="admin-split-grid">
          <div className="booking-card">
            <h3>Giá phòng theo ngày — {selectedRoom.name}</h3>
            <form className="admin-inline-form" onSubmit={saveRate}>
              <label>
                Ngày
                <input type="date" required value={rateDate} onChange={(e) => setRateDate(e.target.value)} />
              </label>
              <label>
                Giá / đêm (VND)
                <input required value={ratePrice} onChange={(e) => setRatePrice(e.target.value)} />
              </label>
              <button type="submit" className="button primary" disabled={busy}>Lưu giá</button>
            </form>
            {!rates.length ? (
              <p className="booking-meta">Chưa có cấu hình giá theo ngày.</p>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Ngày</th>
                      <th>Giá</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rates.map((rate) => (
                      <tr key={rate.id}>
                        <td>{bookingDate(rate.rate_date)}</td>
                        <td>{bookingMoney(rate.price, rate.currency)}</td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => {
                                setRateDate(rate.rate_date.slice(0, 10));
                                setRatePrice(rate.price);
                              }}
                            >
                              Sửa
                            </button>
                            <button type="button" className="button secondary" disabled={busy} onClick={() => deleteChild(`/api/admin/room-rates/${rate.id}`, `giá ngày ${bookingDate(rate.rate_date)}`)}>
                              Xóa
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="booking-card">
            <h3>Tồn phòng theo ngày — {selectedRoom.name}</h3>
            <form className="admin-inline-form" onSubmit={saveInventory}>
              <label>
                Ngày
                <input type="date" required value={invDate} onChange={(e) => setInvDate(e.target.value)} />
              </label>
              <label>
                Tổng số phòng
                <input type="number" min={0} max={1000000} required value={invTotal} onChange={(e) => setInvTotal(e.target.value)} />
              </label>
              <button type="submit" className="button primary" disabled={busy}>Lưu tồn</button>
            </form>
            {!inventory.length ? (
              <p className="booking-meta">Chưa có cấu hình tồn phòng.</p>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Ngày</th>
                      <th>Tổng</th>
                      <th>Đã giữ</th>
                      <th>Còn trống</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {inventory.map((inv) => (
                      <tr key={inv.id}>
                        <td>{bookingDate(inv.inventory_date)}</td>
                        <td>{inv.total_rooms}</td>
                        <td>{inv.reserved_rooms}</td>
                        <td>{inv.total_rooms - inv.reserved_rooms}</td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => {
                                setInvDate(inv.inventory_date.slice(0, 10));
                                setInvTotal(String(inv.total_rooms));
                              }}
                            >
                              Sửa
                            </button>
                            <button
                              type="button"
                              className="button secondary"
                              disabled={busy || inv.reserved_rooms > 0}
                              title={inv.reserved_rooms > 0 ? "Đã có phòng được giữ" : undefined}
                              onClick={() => deleteChild(`/api/admin/room-inventory/${inv.id}`, `tồn ngày ${bookingDate(inv.inventory_date)}`)}
                            >
                              Xóa
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function AdminRestaurantResources({
  selectedPlaceId,
  onSelectPlace,
}: {
  selectedPlaceId: number | null;
  onSelectPlace: (id: number | null) => void;
}) {
  const [tables, setTables] = useState<TableRow[]>([]);
  const [schedules, setSchedules] = useState<ScheduleRow[]>([]);
  const [loading, setLoading] = useState(false);
  const showLoading = useMinLoading(loading);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);

  const [tableForm, setTableForm] = useState<{ id?: number; tableCode: string; capacity: string; status: "ACTIVE" | "INACTIVE" }>({
    tableCode: "",
    capacity: "4",
    status: "ACTIVE",
  });
  const [scheduleForm, setScheduleForm] = useState({
    weekday: "1",
    openTime: "09:00",
    closeTime: "22:00",
    maxDuration: "120",
  });

  useEffect(() => {
    if (!selectedPlaceId) return;
    const controller = new AbortController();
    Promise.all([
      apiPage<TableRow>(`/api/admin/restaurant-tables?parentId=${selectedPlaceId}&limit=100`, { signal: controller.signal }),
      apiPage<ScheduleRow>(`/api/admin/restaurant-schedules?parentId=${selectedPlaceId}&limit=20`, { signal: controller.signal }),
    ])
      .then(([tRes, sRes]) => {
        if (controller.signal.aborted) return;
        setTables(tRes.data);
        setSchedules(sRes.data);
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selectedPlaceId, reload]);

  async function saveTable(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlaceId || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        restaurantId: selectedPlaceId,
        tableCode: tableForm.tableCode.trim(),
        capacity: Number(tableForm.capacity),
        status: tableForm.status,
      };
      if (tableForm.id) {
        await api(`/api/admin/restaurant-tables/${tableForm.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        setNotice(`Đã cập nhật bàn ${payload.tableCode}.`);
      } else {
        await api("/api/admin/restaurant-tables", { method: "POST", body: JSON.stringify(payload) });
        setNotice(`Đã lưu bàn ${payload.tableCode}.`);
      }
      setTableForm({ tableCode: "", capacity: "4", status: "ACTIVE" });
      setReload((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveSchedule(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlaceId || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/admin/restaurant-schedules", {
        method: "PUT",
        body: JSON.stringify({
          restaurantId: selectedPlaceId,
          weekday: Number(scheduleForm.weekday),
          openMinute: parseTimeToMinute(scheduleForm.openTime),
          closeMinute: parseTimeToMinute(scheduleForm.closeTime),
          maxDuration: Number(scheduleForm.maxDuration),
        }),
      });
      setNotice(`Đã lưu lịch phục vụ ${weekdayLabels[Number(scheduleForm.weekday)]}.`);
      setReload((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(path: string, label: string) {
    if (busy || !window.confirm(`Xóa ${label}?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, { method: "DELETE" });
      setNotice(`Đã xóa ${label}.`);
      setReload((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="admin-section" aria-labelledby="admin-restaurants-heading">
      <div className="admin-section-header">
        <div>
          <h2 id="admin-restaurants-heading">Nhà hàng: Bàn &amp; Lịch phục vụ</h2>
          <p className="booking-meta">Mỗi thứ trong tuần có một khung giờ nhận đặt bàn và thời lượng tối đa.</p>
        </div>
      </div>

      <PlacePicker kind="RESTAURANT" selectedPlaceId={selectedPlaceId} onSelect={onSelectPlace} />

      {notice && <p className="booking-notice" role="status">{notice}</p>}
      {error && <p className="booking-error" role="alert">{error}</p>}

      {selectedPlaceId && (
        <div className="admin-split-grid">
          <div className="booking-card">
            <h3>{tableForm.id ? `Sửa bàn #${tableForm.id}` : "Thêm / cập nhật bàn"}</h3>
            <form className="admin-inline-form" onSubmit={saveTable}>
              <label>
                Mã bàn *
                <input required maxLength={50} value={tableForm.tableCode} placeholder="VD: B01" onChange={(e) => setTableForm({ ...tableForm, tableCode: e.target.value })} />
              </label>
              <label>
                Sức chứa (khách)
                <input type="number" min={1} max={1000} required value={tableForm.capacity} onChange={(e) => setTableForm({ ...tableForm, capacity: e.target.value })} />
              </label>
              <label>
                Trạng thái
                <select value={tableForm.status} onChange={(e) => setTableForm({ ...tableForm, status: e.target.value as "ACTIVE" | "INACTIVE" })}>
                  <option value="ACTIVE">Đang mở</option>
                  <option value="INACTIVE">Ngưng hoạt động</option>
                </select>
              </label>
              <div className="admin-row-actions">
                <button type="submit" className="button primary" disabled={busy}>{tableForm.id ? "Cập nhật bàn" : "Thêm bàn"}</button>
                {tableForm.id && (
                  <button type="button" className="button secondary" onClick={() => setTableForm({ tableCode: "", capacity: "4", status: "ACTIVE" })}>Hủy</button>
                )}
              </div>
            </form>
            {showLoading ? <CatLoader size={60} label="Đang tải danh sách bàn…" /> : !tables.length ? (
              <p className="booking-meta">Chưa có bàn nào được cấu hình.</p>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Mã bàn</th>
                      <th>Sức chứa</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tables.map((t) => (
                      <tr key={t.id}>
                        <td><strong>{t.table_code}</strong></td>
                        <td>{t.capacity} khách</td>
                        <td>{statusLabels[t.status]}</td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => setTableForm({ id: t.id, tableCode: t.table_code, capacity: String(t.capacity), status: t.status })}
                            >
                              Sửa
                            </button>
                            <button type="button" className="button secondary" disabled={busy} onClick={() => removeItem(`/api/admin/restaurant-tables/${t.id}`, `bàn ${t.table_code}`)}>
                              Xóa
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="booking-card">
            <h3>Lịch phục vụ theo thứ</h3>
            <form className="admin-inline-form" onSubmit={saveSchedule}>
              <label>
                Thứ
                <select value={scheduleForm.weekday} onChange={(e) => setScheduleForm({ ...scheduleForm, weekday: e.target.value })}>
                  {weekdayLabels.map((label, idx) => (
                    <option key={idx} value={idx}>{label}</option>
                  ))}
                </select>
              </label>
              <label>
                Giờ mở
                <input type="time" required value={scheduleForm.openTime} onChange={(e) => setScheduleForm({ ...scheduleForm, openTime: e.target.value })} />
              </label>
              <label>
                Giờ đóng
                <input type="time" required value={scheduleForm.closeTime} onChange={(e) => setScheduleForm({ ...scheduleForm, closeTime: e.target.value })} />
              </label>
              <label>
                Thời lượng tối đa (phút)
                <input type="number" min={1} max={1440} required value={scheduleForm.maxDuration} onChange={(e) => setScheduleForm({ ...scheduleForm, maxDuration: e.target.value })} />
              </label>
              <button type="submit" className="button primary" disabled={busy}>Lưu lịch</button>
            </form>
            {showLoading ? <CatLoader size={60} label="Đang tải lịch phục vụ…" /> : !schedules.length ? (
              <p className="booking-meta">Chưa có lịch phục vụ nào.</p>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Thứ</th>
                      <th>Khung giờ</th>
                      <th>Tối đa</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {schedules.map((s) => (
                      <tr key={s.id}>
                        <td><strong>{weekdayLabels[s.weekday] ?? s.weekday}</strong></td>
                        <td>{bookingTime(s.open_minute)} – {bookingTime(s.close_minute)}</td>
                        <td>{s.max_duration} phút</td>
                        <td>
                          <div className="admin-row-actions">
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => setScheduleForm({
                                weekday: String(s.weekday),
                                openTime: bookingTime(s.open_minute),
                                closeTime: bookingTime(s.close_minute),
                                maxDuration: String(s.max_duration),
                              })}
                            >
                              Sửa
                            </button>
                            <button type="button" className="button secondary" disabled={busy} onClick={() => removeItem(`/api/admin/restaurant-schedules/${s.id}`, `lịch ${weekdayLabels[s.weekday]}`)}>
                              Xóa
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

export function AdminAttractionResources({
  selectedPlaceId,
  onSelectPlace,
}: {
  selectedPlaceId: number | null;
  onSelectPlace: (id: number | null) => void;
}) {
  const [tickets, setTickets] = useState<TicketTypeRow[]>([]);
  const [selectedTicketId, setSelectedTicketId] = useState<number | null>(null);
  const [inventory, setInventory] = useState<TicketInventoryRow[]>([]);
  const [loading, setLoading] = useState(false);
  const showLoading = useMinLoading(loading);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reloadTickets, setReloadTickets] = useState(0);
  const [reloadInv, setReloadInv] = useState(0);

  const [ticketForm, setTicketForm] = useState<{
    id?: number;
    name: string;
    description: string;
    price: string;
    status: "ACTIVE" | "INACTIVE";
  }>({ name: "", description: "", price: "100000", status: "ACTIVE" });

  const [invDate, setInvDate] = useState(todayVN());
  const [invTotal, setInvTotal] = useState("10");

  useEffect(() => {
    if (!selectedPlaceId) return;
    const controller = new AbortController();
    apiPage<TicketTypeRow>(`/api/admin/ticket-types?parentId=${selectedPlaceId}&limit=100`, { signal: controller.signal })
      .then((res) => {
        if (controller.signal.aborted) return;
        setTickets(res.data);
        setSelectedTicketId((prev) => (prev && res.data.some((t) => t.id === prev) ? prev : res.data[0]?.id ?? null));
        setError("");
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [selectedPlaceId, reloadTickets]);

  useEffect(() => {
    if (!selectedTicketId) return;
    const controller = new AbortController();
    apiPage<TicketInventoryRow>(`/api/admin/ticket-inventory?parentId=${selectedTicketId}&limit=100`, { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) setInventory(res.data);
      })
      .catch((e) => {
        if (!controller.signal.aborted) setError(messageOf(e));
      });
    return () => controller.abort();
  }, [selectedTicketId, reloadInv]);

  async function saveTicket(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlaceId || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = {
        attractionId: selectedPlaceId,
        name: ticketForm.name.trim(),
        description: ticketForm.description.trim() || null,
        price: ticketForm.price.trim(),
        currency: "VND" as const,
        status: ticketForm.status,
      };
      if (ticketForm.id) {
        await api(`/api/admin/ticket-types/${ticketForm.id}`, { method: "PATCH", body: JSON.stringify(payload) });
        setNotice(`Đã cập nhật loại vé ${payload.name}.`);
      } else {
        const created = await api<TicketTypeRow>("/api/admin/ticket-types", { method: "POST", body: JSON.stringify(payload) });
        setNotice(`Đã lưu loại vé ${created.name}.`);
        setSelectedTicketId(created.id);
      }
      setTicketForm({ name: "", description: "", price: "100000", status: "ACTIVE" });
      setReloadTickets((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function saveInventory(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTicketId || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/api/admin/ticket-inventory", {
        method: "PUT",
        body: JSON.stringify({ ticketTypeId: selectedTicketId, date: invDate, totalQuantity: Number(invTotal) }),
      });
      setNotice(`Đã lưu tồn vé ngày ${bookingDate(invDate)}.`);
      setReloadInv((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeItem(path: string, label: string, refreshTickets = false) {
    if (busy || !window.confirm(`Xóa ${label}?`)) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api(path, { method: "DELETE" });
      setNotice(`Đã xóa ${label}.`);
      if (refreshTickets) setReloadTickets((n) => n + 1);
      else setReloadInv((n) => n + 1);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  const selectedTicket = tickets.find((t) => t.id === selectedTicketId) ?? null;

  return (
    <section className="admin-section" aria-labelledby="admin-attractions-heading">
      <div className="admin-section-header">
        <div>
          <h2 id="admin-attractions-heading">Điểm tham quan: Loại vé &amp; Tồn vé</h2>
          <p className="booking-meta">Vé chỉ mở bán khi trạng thái Đang mở (ACTIVE) và có tồn vé theo ngày.</p>
        </div>
      </div>

      <PlacePicker kind="ATTRACTION" selectedPlaceId={selectedPlaceId} onSelect={onSelectPlace} />

      {notice && <p className="booking-notice" role="status">{notice}</p>}
      {error && <p className="booking-error" role="alert">{error}</p>}

      {selectedPlaceId && (
        <div className="admin-split-grid">
          <div className="booking-card">
            <h3>{ticketForm.id ? `Sửa loại vé #${ticketForm.id}` : "Thêm loại vé"}</h3>
            <form className="admin-inline-form" onSubmit={saveTicket}>
              <label>
                Tên loại vé *
                <input required maxLength={120} value={ticketForm.name} placeholder="VD: Vé người lớn" onChange={(e) => setTicketForm({ ...ticketForm, name: e.target.value })} />
              </label>
              <label>
                Giá vé (VND) *
                <input required value={ticketForm.price} onChange={(e) => setTicketForm({ ...ticketForm, price: e.target.value })} />
              </label>
              <label>
                Trạng thái
                <select value={ticketForm.status} onChange={(e) => setTicketForm({ ...ticketForm, status: e.target.value as "ACTIVE" | "INACTIVE" })}>
                  <option value="ACTIVE">Đang mở</option>
                  <option value="INACTIVE">Ngưng hoạt động</option>
                </select>
              </label>
              <label>
                Mô tả
                <input maxLength={5000} value={ticketForm.description} onChange={(e) => setTicketForm({ ...ticketForm, description: e.target.value })} />
              </label>
              <div className="admin-row-actions">
                <button type="submit" className="button primary" disabled={busy}>{ticketForm.id ? "Cập nhật vé" : "Thêm loại vé"}</button>
                {ticketForm.id && (
                  <button type="button" className="button secondary" onClick={() => setTicketForm({ name: "", description: "", price: "100000", status: "ACTIVE" })}>Hủy</button>
                )}
              </div>
            </form>
            {showLoading ? <CatLoader size={60} label="Đang tải danh sách vé…" /> : !tickets.length ? (
              <p className="booking-meta">Chưa có loại vé nào.</p>
            ) : (
              <div className="admin-table-wrap">
                <table className="admin-table">
                  <thead>
                    <tr>
                      <th>Loại vé</th>
                      <th>Giá</th>
                      <th>Trạng thái</th>
                      <th>Thao tác</th>
                    </tr>
                  </thead>
                  <tbody>
                    {tickets.map((t) => (
                      <tr key={t.id} className={t.id === selectedTicketId ? "is-selected-row" : ""}>
                        <td><strong>{t.name}</strong></td>
                        <td>{bookingMoney(t.price, t.currency)}</td>
                        <td>{statusLabels[t.status]}</td>
                        <td>
                          <div className="admin-row-actions">
                            <button type="button" className={`button ${t.id === selectedTicketId ? "primary" : "secondary"}`} onClick={() => setSelectedTicketId(t.id)}>
                              {t.id === selectedTicketId ? "Đang chọn" : "Chọn tồn"}
                            </button>
                            <button
                              type="button"
                              className="button secondary"
                              onClick={() => setTicketForm({ id: t.id, name: t.name, description: t.description ?? "", price: t.price, status: t.status })}
                            >
                              Sửa
                            </button>
                            <button type="button" className="button secondary" disabled={busy} onClick={() => removeItem(`/api/admin/ticket-types/${t.id}`, `loại vé ${t.name}`, true)}>
                              Xóa
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="booking-card">
            <h3>{selectedTicket ? `Tồn vé theo ngày — ${selectedTicket.name}` : "Tồn vé theo ngày"}</h3>
            {!selectedTicket ? (
              <p className="booking-meta">Chọn một loại vé để cấu hình tồn vé theo ngày.</p>
            ) : (
              <>
                <form className="admin-inline-form" onSubmit={saveInventory}>
                  <label>
                    Ngày
                    <input type="date" required value={invDate} onChange={(e) => setInvDate(e.target.value)} />
                  </label>
                  <label>
                    Tổng số vé
                    <input type="number" min={0} max={1000000} required value={invTotal} onChange={(e) => setInvTotal(e.target.value)} />
                  </label>
                  <button type="submit" className="button primary" disabled={busy}>Lưu tồn vé</button>
                </form>
                {!inventory.length ? (
                  <p className="booking-meta">Chưa có tồn vé theo ngày.</p>
                ) : (
                  <div className="admin-table-wrap">
                    <table className="admin-table">
                      <thead>
                        <tr>
                          <th>Ngày</th>
                          <th>Tổng</th>
                          <th>Đã giữ</th>
                          <th>Còn</th>
                          <th>Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {inventory.map((inv) => (
                          <tr key={inv.id}>
                            <td>{bookingDate(inv.inventory_date)}</td>
                            <td>{inv.total_quantity}</td>
                            <td>{inv.reserved_quantity}</td>
                            <td>{inv.total_quantity - inv.reserved_quantity}</td>
                            <td>
                              <div className="admin-row-actions">
                                <button
                                  type="button"
                                  className="button secondary"
                                  onClick={() => {
                                    setInvDate(inv.inventory_date.slice(0, 10));
                                    setInvTotal(String(inv.total_quantity));
                                  }}
                                >
                                  Sửa
                                </button>
                                <button
                                  type="button"
                                  className="button secondary"
                                  disabled={busy || inv.reserved_quantity > 0}
                                  onClick={() => removeItem(`/api/admin/ticket-inventory/${inv.id}`, `tồn vé ngày ${bookingDate(inv.inventory_date)}`)}
                                >
                                  Xóa
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

