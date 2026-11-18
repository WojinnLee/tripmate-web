"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, apiPage, messageOf, RequestError } from "@/lib/client-api";
import { bookingStatuses, type Booking } from "@/lib/booking-display";
import {
  cleanTripDescription,
  datesInRange,
  estimateRoadLeg,
  formatDistanceKm,
  formatTravelDuration,
  formatTripDate,
  formatTripMoney,
  googleMapsDirectionsUrl,
  googleMapsPlaceUrl,
  isoDate,
  minutesToTime,
  parseCoordinates,
  placeKinds,
  tripRoles,
  tripStatuses,
  type TripBudget,
  type TripDay,
  type TripDetail as TripDetailData,
  type TripItem,
  type TripRole,
  type TripStatus,
} from "@/lib/trip-display";
import { AuthEntry } from "./auth-entry";
import { useSession } from "./session-provider";
import { TripRouteMap } from "./trip-route-map";
import { Icon } from "./ui/icon";

type Loaded = {
  key: string;
  trip?: TripDetailData;
  budget?: TripBudget;
  error?: Error;
};

type DestinationOption = { id: number; name: string };
type PlaceOption = {
  id: number;
  name: string;
  kind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  address?: string | null;
};

const moneyPattern = /^(0|[1-9]\d{0,11})(\.\d{1,2})?$/;

export function TripDetail({ tripId }: { tripId: number }) {
  const router = useRouter();
  const { user, setUser } = useSession();

  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<Loaded>({ key: "" });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [mutationError, setMutationError] = useState("");
  const [authOpen, setAuthOpen] = useState(false);

  // Reference data
  const [destinations, setDestinations] = useState<DestinationOption[]>([]);
  const [myBookings, setMyBookings] = useState<Booking[]>([]);
  const [bookingsLoaded, setBookingsLoaded] = useState(false);
  const [selectedBookingId, setSelectedBookingId] = useState("");

  // Edit trip dialog state
  const [editTripOpen, setEditTripOpen] = useState(false);
  const [tripTitle, setTripTitle] = useState("");
  const [tripDestId, setTripDestId] = useState("");
  const [tripStart, setTripStart] = useState("");
  const [tripEnd, setTripEnd] = useState("");
  const [tripBudgetInput, setTripBudgetInput] = useState("0");
  const [tripStatus, setTripStatus] = useState<TripStatus>("DRAFT");
  const [tripDesc, setTripDesc] = useState("");
  const [tripFormError, setTripFormError] = useState("");

  // Add day dialog state
  const [addDayOpen, setAddDayOpen] = useState(false);
  const [newDayDate, setNewDayDate] = useState("");
  const [newDayNote, setNewDayNote] = useState("");
  const [dayFormError, setDayFormError] = useState("");

  // Edit day note state
  const [editingDayId, setEditingDayId] = useState<number | null>(null);
  const [editingDayNote, setEditingDayNote] = useState("");

  // Activity dialog state (create or edit)
  const [itemDialogState, setItemDialogState] = useState<{
    mode: "create" | "edit";
    dayId: number;
    item?: TripItem;
  } | null>(null);
  const [itemTitle, setItemTitle] = useState("");
  const [itemPlaceId, setItemPlaceId] = useState<number | null>(null);
  const [itemPlaceName, setItemPlaceName] = useState("");
  const [itemStartTime, setItemStartTime] = useState("");
  const [itemEndTime, setItemEndTime] = useState("");
  const [itemEstCost, setItemEstCost] = useState("0");
  const [itemActCost, setItemActCost] = useState("");
  const [itemNote, setItemNote] = useState("");
  const [itemFormError, setItemFormError] = useState("");

  // Place search inside activity dialog
  const [placeQuery, setPlaceQuery] = useState("");
  const [placeKind, setPlaceKind] = useState("");
  const [placeResults, setPlaceResults] = useState<PlaceOption[]>([]);
  const [placeSearching, setPlaceSearching] = useState(false);

  // Member management state
  const [memberIdentity, setMemberIdentity] = useState("");
  const [memberRole, setMemberRole] = useState<"EDITOR" | "VIEWER">("EDITOR");

  const authDialog = useRef<HTMLDialogElement>(null);
  const editTripDialog = useRef<HTMLDialogElement>(null);
  const deleteTripDialog = useRef<HTMLDialogElement>(null);
  const addDayDialog = useRef<HTMLDialogElement>(null);
  const itemDialog = useRef<HTMLDialogElement>(null);
  const loginTrigger = useRef<HTMLButtonElement>(null);
  const pending = useRef(false);

  const key = `trip:${tripId}:${retry}:${user?.id ?? "anonymous"}`;
  const loading = loaded.key !== key;
  const trip = loading ? undefined : loaded.trip;
  const budget = loading ? undefined : loaded.budget;
  const error = loading ? undefined : loaded.error;
  const needsLogin = error instanceof RequestError && error.status === 401;

  const myRole: TripRole | undefined = trip?.members.find((m) => m.user_id === user?.id)?.role;
  const isOwner = myRole === "OWNER";
  const canEdit = myRole === "OWNER" || myRole === "EDITOR";

  useEffect(() => {
    const controller = new AbortController();
    Promise.all([
      api<TripDetailData>(`/api/trips/${tripId}`, { signal: controller.signal }),
      api<TripBudget>(`/api/trips/${tripId}/budget`, { signal: controller.signal }),
    ])
      .then(([tripData, budgetData]) => {
        if (!controller.signal.aborted) {
          setLoaded({ key, trip: tripData, budget: budgetData });
        }
      })
      .catch((cause: unknown) => {
        if (controller.signal.aborted) return;
        setLoaded({ key, error: cause instanceof Error ? cause : new Error(messageOf(cause)) });
        if (cause instanceof RequestError && cause.status === 401 && user) setUser(null);
      });
    return () => controller.abort();
  }, [tripId, key, setUser, user]);

  // Load user's bookings when they have edit permission
  useEffect(() => {
    if (!trip || !canEdit || bookingsLoaded) return;
    const controller = new AbortController();
    apiPage<Booking>("/api/bookings?limit=50", { signal: controller.signal })
      .then((res) => {
        if (!controller.signal.aborted) {
          setMyBookings(res.data);
          setBookingsLoaded(true);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setBookingsLoaded(true);
      });
    return () => controller.abort();
  }, [trip, canEdit, bookingsLoaded]);

  async function refreshTrip(successMessage?: string) {
    if (successMessage) setNotice(successMessage);
    setMutationError("");
    setRetry((v) => v + 1);
  }

  async function runAction(fn: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setMutationError("");
    try {
      await fn();
    } catch (cause) {
      setMutationError(messageOf(cause));
      if (cause instanceof RequestError && cause.status === 401) setUser(null);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function openEditTrip() {
    if (!trip) return;
    setTripFormError("");
    setTripTitle(trip.title);
    setTripDestId(trip.destination_id ? String(trip.destination_id) : "");
    setTripStart(isoDate(trip.start_date));
    setTripEnd(isoDate(trip.end_date));
    setTripBudgetInput(trip.estimated_budget);
    setTripStatus(trip.status);
    setTripDesc(cleanTripDescription(trip.description));
    setEditTripOpen(true);
    editTripDialog.current?.showModal();
    if (!destinations.length) {
      try {
        setDestinations(await api<DestinationOption[]>("/api/trips/suggestions"));
      } catch {
        // Ignore if destinations fail to load; user can keep existing destination.
      }
    }
  }

  async function handleUpdateTrip(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!trip || pending.current) return;
    if (!tripTitle.trim()) {
      setTripFormError("Vui lòng nhập tên chuyến đi.");
      return;
    }
    if (!tripStart || !tripEnd || tripEnd < tripStart) {
      setTripFormError("Ngày kết thúc phải từ ngày bắt đầu trở đi.");
      return;
    }
    const cleanBudget = tripBudgetInput.trim() || "0";
    if (!moneyPattern.test(cleanBudget)) {
      setTripFormError("Ngân sách dự kiến phải là số không âm hợp lệ.");
      return;
    }

    pending.current = true;
    setBusy(true);
    setTripFormError("");
    try {
      await api(`/api/trips/${trip.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: tripTitle.trim(),
          description: tripDesc.trim() || null,
          destinationId: tripDestId ? Number(tripDestId) : null,
          startDate: tripStart,
          endDate: tripEnd,
          estimatedBudget: cleanBudget,
          status: tripStatus,
        }),
      });
      editTripDialog.current?.close();
      await refreshTrip("Đã cập nhật thông tin chuyến đi.");
    } catch (cause) {
      setTripFormError(messageOf(cause));
      if (cause instanceof RequestError && cause.status === 401) setUser(null);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function handleDeleteTrip() {
    if (!trip || pending.current) return;
    pending.current = true;
    setBusy(true);
    setMutationError("");
    try {
      await api(`/api/trips/${trip.id}`, { method: "DELETE" });
      deleteTripDialog.current?.close();
      router.push("/trips");
    } catch (cause) {
      deleteTripDialog.current?.close();
      setMutationError(messageOf(cause));
      if (cause instanceof RequestError && cause.status === 401) setUser(null);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  const missingDates = trip
    ? datesInRange(trip.start_date, trip.end_date).filter(
        (d) => !trip.days.some((existing) => isoDate(existing.trip_date) === d),
      )
    : [];

  function openAddDay() {
    if (!missingDates.length) return;
    setDayFormError("");
    setNewDayDate(missingDates[0]);
    setNewDayNote("");
    setAddDayOpen(true);
    addDayDialog.current?.showModal();
  }

  async function handleAddDay(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!trip || pending.current) return;
    pending.current = true;
    setBusy(true);
    setDayFormError("");
    try {
      await api(`/api/trips/${trip.id}/days`, {
        method: "POST",
        body: JSON.stringify({
          date: newDayDate,
          note: newDayNote.trim() || null,
        }),
      });
      addDayDialog.current?.close();
      await refreshTrip("Đã thêm ngày vào lịch trình.");
    } catch (cause) {
      setDayFormError(messageOf(cause));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function handleSaveDayNote(dayId: number) {
    if (!trip) return;
    await runAction(async () => {
      await api(`/api/trips/${trip.id}/days/${dayId}`, {
        method: "PATCH",
        body: JSON.stringify({ note: editingDayNote.trim() || null }),
      });
      setEditingDayId(null);
      await refreshTrip("Đã cập nhật ghi chú ngày.");
    });
  }

  async function handleDeleteDay(day: TripDay) {
    if (!trip) return;
    await runAction(async () => {
      await api(`/api/trips/${trip.id}/days/${day.id}`, { method: "DELETE" });
      await refreshTrip(`Đã xóa Ngày ${day.day_number} (${formatTripDate(day.trip_date)}).`);
    });
  }

  async function searchPlaces(queryText: string, kindFilter: string) {
    if (!trip) return;
    setPlaceSearching(true);
    try {
      const params = new URLSearchParams({ limit: "12" });
      if (trip.destination_id) params.set("destinationId", String(trip.destination_id));
      if (queryText.trim()) params.set("search", queryText.trim());
      if (kindFilter) params.set("kind", kindFilter);
      const res = await apiPage<PlaceOption>(`/api/places?${params.toString()}`);
      setPlaceResults(res.data);
    } catch {
      setPlaceResults([]);
    } finally {
      setPlaceSearching(false);
    }
  }

  async function loadFavoritePlaces() {
    setPlaceSearching(true);
    try {
      const favs = await api<
        { placeId: number; name: string; kind: "HOTEL" | "RESTAURANT" | "ATTRACTION"; address: string | null }[]
      >("/api/favorites");
      setPlaceResults(
        favs.map((f) => ({
          id: f.placeId,
          name: f.name,
          kind: f.kind,
          address: f.address,
        })),
      );
    } catch {
      setPlaceResults([]);
    } finally {
      setPlaceSearching(false);
    }
  }

  function openCreateItem(dayId: number) {
    setItemFormError("");
    setItemTitle("");
    setItemPlaceId(null);
    setItemPlaceName("");
    setItemStartTime("");
    setItemEndTime("");
    setItemEstCost("0");
    setItemActCost("");
    setItemNote("");
    setPlaceQuery("");
    setPlaceKind("");
    setPlaceResults([]);
    setItemDialogState({ mode: "create", dayId });
    itemDialog.current?.showModal();
    void searchPlaces("", "");
  }

  function openEditItem(dayId: number, item: TripItem) {
    setItemFormError("");
    setItemTitle(item.title);
    setItemPlaceId(item.place_id);
    setItemPlaceName(item.place?.name ?? "");
    setItemStartTime(minutesToTime(item.start_minute));
    setItemEndTime(minutesToTime(item.end_minute));
    setItemEstCost(item.estimated_cost);
    setItemActCost(item.actual_cost ?? "");
    setItemNote(item.note ?? "");
    setPlaceQuery("");
    setPlaceKind("");
    setPlaceResults([]);
    setItemDialogState({ mode: "edit", dayId, item });
    itemDialog.current?.showModal();
    void searchPlaces("", "");
  }

  async function handleSaveItem(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!trip || !itemDialogState || pending.current) return;
    if (!itemTitle.trim()) {
      setItemFormError("Vui lòng nhập tên hoạt động.");
      return;
    }
    if ((itemStartTime !== "") !== (itemEndTime !== "")) {
      setItemFormError("Vui lòng nhập cả giờ bắt đầu và giờ kết thúc, hoặc để trống cả hai.");
      return;
    }
    if (itemStartTime && itemEndTime && itemStartTime >= itemEndTime) {
      setItemFormError("Giờ kết thúc phải sau giờ bắt đầu.");
      return;
    }
    const cleanEst = itemEstCost.trim() || "0";
    if (!moneyPattern.test(cleanEst)) {
      setItemFormError("Chi phí ước tính phải là số không âm hợp lệ.");
      return;
    }
    const cleanAct = itemActCost.trim();
    if (cleanAct && !moneyPattern.test(cleanAct)) {
      setItemFormError("Chi phí thực tế phải là số không âm hợp lệ.");
      return;
    }

    const payload = {
      placeId: itemPlaceId,
      title: itemTitle.trim(),
      note: itemNote.trim() || null,
      startTime: itemStartTime || null,
      endTime: itemEndTime || null,
      estimatedCost: cleanEst,
      actualCost: cleanAct || null,
    };

    pending.current = true;
    setBusy(true);
    setItemFormError("");
    try {
      if (itemDialogState.mode === "create") {
        await api(`/api/trips/${trip.id}/days/${itemDialogState.dayId}/items`, {
          method: "POST",
          body: JSON.stringify(payload),
        });
        itemDialog.current?.close();
        await refreshTrip("Đã thêm hoạt động vào lịch trình.");
      } else if (itemDialogState.item) {
        await api(`/api/trips/${trip.id}/items/${itemDialogState.item.id}`, {
          method: "PATCH",
          body: JSON.stringify(payload),
        });
        itemDialog.current?.close();
        await refreshTrip("Đã cập nhật hoạt động.");
      }
    } catch (cause) {
      setItemFormError(messageOf(cause));
      if (cause instanceof RequestError && cause.status === 401) setUser(null);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  async function handleDeleteItem(item: TripItem) {
    if (!trip) return;
    await runAction(async () => {
      await api(`/api/trips/${trip.id}/items/${item.id}`, { method: "DELETE" });
      await refreshTrip(`Đã xóa hoạt động "${item.title}".`);
    });
  }

  async function handleMoveItem(day: TripDay, index: number, direction: -1 | 1) {
    if (!trip) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= day.items.length) return;
    const nextIds = day.items.map((item) => item.id);
    [nextIds[index], nextIds[targetIndex]] = [nextIds[targetIndex], nextIds[index]];

    await runAction(async () => {
      await api(`/api/trips/${trip.id}/items/reorder`, {
        method: "PATCH",
        body: JSON.stringify({ dayId: day.id, itemIds: nextIds }),
      });
      await refreshTrip("Đã cập nhật thứ tự hoạt động.");
    });
  }

  async function handleLinkBooking(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!trip || !selectedBookingId) return;
    await runAction(async () => {
      await api(`/api/trips/${trip.id}/bookings`, {
        method: "POST",
        body: JSON.stringify({ bookingId: Number(selectedBookingId) }),
      });
      setSelectedBookingId("");
      await refreshTrip("Đã liên kết booking vào chuyến đi.");
    });
  }

  async function handleUnlinkBooking(bookingId: number) {
    if (!trip) return;
    await runAction(async () => {
      await api(`/api/trips/${trip.id}/bookings/${bookingId}`, { method: "DELETE" });
      await refreshTrip("Đã gỡ liên kết booking khỏi chuyến đi.");
    });
  }

  async function handleAddMember(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!trip) return;
    const trimmed = memberIdentity.trim();
    if (!trimmed) {
      setMutationError("Vui lòng nhập email hoặc ID người dùng.");
      return;
    }
    const body = /^\d+$/.test(trimmed)
      ? { userId: Number(trimmed), role: memberRole }
      : { email: trimmed, role: memberRole };

    await runAction(async () => {
      await api(`/api/trips/${trip.id}/members`, {
        method: "POST",
        body: JSON.stringify(body),
      });
      setMemberIdentity("");
      await refreshTrip("Đã thêm hoặc cập nhật quyền thành viên.");
    });
  }

  async function handleUpdateMemberRole(userId: number, role: "EDITOR" | "VIEWER") {
    if (!trip) return;
    await runAction(async () => {
      await api(`/api/trips/${trip.id}/members`, {
        method: "POST",
        body: JSON.stringify({ userId, role }),
      });
      await refreshTrip("Đã cập nhật quyền thành viên.");
    });
  }

  async function handleRemoveMember(userId: number, fullName: string) {
    if (!trip) return;
    await runAction(async () => {
      await api(`/api/trips/${trip.id}/members/${userId}`, { method: "DELETE" });
      await refreshTrip(`Đã xóa thành viên ${fullName} khỏi chuyến đi.`);
    });
  }

  const linkedBookingIds = new Set(trip?.bookings.map((b) => b.booking_id) ?? []);
  const linkableBookings = myBookings.filter(
    (b) => b.status !== "CANCELLED" && !linkedBookingIds.has(b.id),
  );

  return (
    <main id="main-content" className="container booking-page" data-ui>
      <div className="booking-page-header">
        <div>
          <Link className="text-link" href="/trips">
            <Icon name="previous" /> Chuyến đi của tôi
          </Link>
          <h1>{trip ? trip.title : "Chi tiết chuyến đi"}</h1>
          {trip && (
            <p className="trip-header-meta">
              {trip.destination ? `${trip.destination.name} · ` : ""}
              {formatTripDate(trip.start_date)} – {formatTripDate(trip.end_date)}
            </p>
          )}
        </div>
        <div className="booking-actions">
          {trip && (
            <>
              {canEdit && (
                <button className="button secondary" onClick={openEditTrip} disabled={busy}>
                  <Icon name="edit" /> Sửa chuyến đi
                </button>
              )}
              {isOwner && (
                <button
                  className="button secondary trip-danger-btn"
                  onClick={() => deleteTripDialog.current?.showModal()}
                  disabled={busy}
                >
                  <Icon name="delete" /> Xóa chuyến đi
                </button>
              )}
              <button
                className="button secondary"
                onClick={() => {
                  setMutationError("");
                  setRetry((v) => v + 1);
                }}
                disabled={busy}
              >
                <Icon name="retry" /> Cập nhật
              </button>
            </>
          )}
        </div>
      </div>

      {notice && user && (
        <p className="booking-notice" role="status">
          {notice}
        </p>
      )}
      {mutationError && (
        <p className="booking-error" role="alert">
          {mutationError}
        </p>
      )}

      {loading ? (
        <section className="booking-card">
          <p role="status">Đang tải thông tin chuyến đi…</p>
        </section>
      ) : needsLogin ? (
        <section className="booking-card">
          <h2>Đăng nhập để xem chuyến đi</h2>
          <p>Bạn cần đăng nhập bằng tài khoản là thành viên của chuyến đi này.</p>
          <button
            ref={loginTrigger}
            className="button primary"
            onClick={() => {
              setAuthOpen(true);
              authDialog.current?.showModal();
            }}
          >
            Đăng nhập / Đăng ký
          </button>
        </section>
      ) : error ? (
        <section className="booking-card">
          <h2>
            {error instanceof RequestError && error.status === 404
              ? "Không tìm thấy chuyến đi"
              : error instanceof RequestError && error.status === 403
                ? "Bạn không có quyền truy cập chuyến đi này"
                : "Chưa tải được chuyến đi"}
          </h2>
          <p role="alert">{messageOf(error)}</p>
          <div className="booking-actions">
            <button className="button secondary" onClick={() => setRetry((v) => v + 1)}>
              Thử lại
            </button>
            <Link className="text-link" href="/trips">
              Về danh sách chuyến đi
            </Link>
          </div>
        </section>
      ) : trip ? (
        <>
          <section className="booking-card booking-row-top">
            <div>
              <div className="trip-badges">
                <span className={`booking-status status-${trip.status.toLowerCase()}`}>
                  {tripStatuses[trip.status] ?? trip.status}
                </span>
                {myRole && (
                  <span className="trip-role-badge">
                    Quyền của bạn: {tripRoles[myRole] ?? myRole}
                  </span>
                )}
              </div>
              {cleanTripDescription(trip.description) && (
                <p className="trip-description">{cleanTripDescription(trip.description)}</p>
              )}
            </div>
          </section>

          <div className="booking-columns">
            {/* LEFT COLUMN: ITINERARY */}
            <div className="booking-list">
              <section className="booking-card">
                <div className="booking-row-top">
                  <div>
                    <h2>Lịch trình theo ngày</h2>
                    <p className="booking-meta">
                      {trip.days.length} ngày trong hành trình
                      {!canEdit && " · Bạn đang ở chế độ chỉ xem"}
                    </p>
                  </div>
                  {canEdit && missingDates.length > 0 && (
                    <button className="button secondary" onClick={openAddDay} disabled={busy}>
                      + Thêm ngày
                    </button>
                  )}
                </div>

                {!trip.days.length ? (
                  <p className="booking-meta">
                    Chưa có ngày nào trong lịch trình.
                    {canEdit && missingDates.length > 0 ? " Nhấn \"+ Thêm ngày\" để bắt đầu." : ""}
                  </p>
                ) : (
                  <div className="trip-days-list">
                    {trip.days.map((day) => (
                      <article className="trip-day-card" key={day.id}>
                        <div className="trip-day-head">
                          <div>
                            <h3>
                              Ngày {day.day_number} · {formatTripDate(day.trip_date)}
                            </h3>
                            {editingDayId === day.id ? (
                              <div className="trip-inline-edit">
                                <input
                                  type="text"
                                  maxLength={5000}
                                  value={editingDayNote}
                                  onChange={(e) => setEditingDayNote(e.target.value)}
                                  placeholder="Ghi chú cho ngày này…"
                                />
                                <button
                                  type="button"
                                  className="button primary"
                                  disabled={busy}
                                  onClick={() => handleSaveDayNote(day.id)}
                                >
                                  Lưu
                                </button>
                                <button
                                  type="button"
                                  className="button secondary"
                                  disabled={busy}
                                  onClick={() => setEditingDayId(null)}
                                >
                                  Hủy
                                </button>
                              </div>
                            ) : (
                              day.note && <p className="booking-meta">{day.note}</p>
                            )}
                          </div>
                          {canEdit && (
                            <div className="trip-day-actions">
                              <button
                                type="button"
                                className="button secondary"
                                disabled={busy}
                                onClick={() => openCreateItem(day.id)}
                              >
                                + Hoạt động
                              </button>
                              <button
                                type="button"
                                className="button secondary"
                                disabled={busy}
                                onClick={() => {
                                  setEditingDayId(day.id);
                                  setEditingDayNote(day.note ?? "");
                                }}
                              >
                                Ghi chú
                              </button>
                              <button
                                type="button"
                                className="button secondary trip-danger-btn"
                                disabled={busy}
                                aria-label={`Xóa Ngày ${day.day_number}`}
                                onClick={() => handleDeleteDay(day)}
                              >
                                <Icon name="delete" size={16} />
                              </button>
                            </div>
                          )}
                        </div>

                        {!day.items.length ? (
                          <p className="booking-meta">Chưa có hoạt động trong ngày này.</p>
                        ) : (
                          <ol className="trip-items-list">
                            {day.items.map((item, idx) => {
                              const currentCoords = parseCoordinates(
                                item.place?.latitude,
                                item.place?.longitude,
                              );
                              const nextItem = day.items[idx + 1];
                              const nextCoords = nextItem
                                ? parseCoordinates(
                                    nextItem.place?.latitude,
                                    nextItem.place?.longitude,
                                  )
                                : null;
                              const legEstimate =
                                currentCoords && nextCoords
                                  ? estimateRoadLeg(currentCoords, nextCoords)
                                  : null;
                              const legDirectionsUrl =
                                currentCoords && nextCoords
                                  ? googleMapsDirectionsUrl([currentCoords, nextCoords])
                                  : null;

                              return (
                                <li className="trip-item-entry" key={item.id}>
                                  <div className="trip-item-row">
                                    <div className="trip-item-main">
                                      <div className="trip-item-top">
                                        <strong>{item.title}</strong>
                                        {item.start_minute != null && item.end_minute != null && (
                                          <span className="trip-time-pill">
                                            {minutesToTime(item.start_minute)} –{" "}
                                            {minutesToTime(item.end_minute)}
                                          </span>
                                        )}
                                        {item.place && (
                                          <span className="trip-place-pill">
                                            <Icon name="place" size={16} />{" "}
                                            {placeKinds[item.place.kind] ?? item.place.kind}:{" "}
                                            {item.place.name}
                                          </span>
                                        )}
                                      </div>
                                      {item.place && (
                                        <p className="booking-meta trip-item-location">
                                          {item.place.address_full
                                            ? item.place.address_full
                                            : currentCoords
                                              ? `Tọa độ: ${currentCoords.lat.toFixed(4)}, ${currentCoords.lng.toFixed(4)}`
                                              : "Chưa có địa chỉ cụ thể"}
                                          {" · "}
                                          <a
                                            className="text-link trip-inline-map-link"
                                            href={googleMapsPlaceUrl({
                                              lat: currentCoords?.lat,
                                              lng: currentCoords?.lng,
                                              name: item.place.name,
                                              address: item.place.address_full,
                                            })}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                          >
                                            Bản đồ <Icon name="external" size={16} />
                                          </a>
                                        </p>
                                      )}
                                      {item.note && <p className="trip-item-note">{item.note}</p>}
                                      <p className="booking-meta">
                                        Dự kiến:{" "}
                                        <strong>
                                          {formatTripMoney(item.estimated_cost, trip.currency)}
                                        </strong>
                                        {item.actual_cost != null && (
                                          <>
                                            {" "}
                                            · Thực tế:{" "}
                                            <strong>
                                              {formatTripMoney(item.actual_cost, trip.currency)}
                                            </strong>
                                          </>
                                        )}
                                      </p>
                                    </div>
                                    {canEdit && (
                                      <div className="trip-item-controls">
                                        <button
                                          type="button"
                                          className="button secondary"
                                          disabled={busy || idx === 0}
                                          aria-label={`Đưa ${item.title} lên trên`}
                                          onClick={() => handleMoveItem(day, idx, -1)}
                                        >
                                          ↑
                                        </button>
                                        <button
                                          type="button"
                                          className="button secondary"
                                          disabled={busy || idx === day.items.length - 1}
                                          aria-label={`Đưa ${item.title} xuống dưới`}
                                          onClick={() => handleMoveItem(day, idx, 1)}
                                        >
                                          ↓
                                        </button>
                                        <button
                                          type="button"
                                          className="button secondary"
                                          disabled={busy}
                                          aria-label={`Sửa ${item.title}`}
                                          onClick={() => openEditItem(day.id, item)}
                                        >
                                          <Icon name="edit" size={16} />
                                        </button>
                                        <button
                                          type="button"
                                          className="button secondary trip-danger-btn"
                                          disabled={busy}
                                          aria-label={`Xóa ${item.title}`}
                                          onClick={() => handleDeleteItem(item)}
                                        >
                                          <Icon name="delete" size={16} />
                                        </button>
                                      </div>
                                    )}
                                  </div>

                                  {nextItem && (
                                    <div className="trip-leg-connector">
                                      <span className="trip-leg-summary">
                                        <Icon name="itinerary" size={16} />{" "}
                                        {legEstimate ? (
                                          <>
                                            Di chuyển tới <strong>{nextItem.title}</strong>:{" "}
                                            <strong>~{formatDistanceKm(legEstimate.roadKm)}</strong> ·{" "}
                                            khoảng{" "}
                                            <strong>
                                              {formatTravelDuration(legEstimate.durationMinutes)}
                                            </strong>
                                          </>
                                        ) : (
                                          <>
                                            Chặng tiếp theo tới <strong>{nextItem.title}</strong>: chưa
                                            đủ tọa độ GPS ở cả hai điểm để ước tính khoảng cách
                                          </>
                                        )}
                                      </span>
                                      {legDirectionsUrl && (
                                        <a
                                          className="text-link trip-inline-map-link"
                                          href={legDirectionsUrl}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                        >
                                          Chỉ đường <Icon name="external" size={16} />
                                        </a>
                                      )}
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ol>
                        )}
                      </article>
                    ))}
                  </div>
                )}
              </section>

              <TripRouteMap
                days={trip.days}
                destinationName={trip.destination?.name}
              />
            </div>

            {/* RIGHT COLUMN: BUDGET, BOOKINGS, MEMBERS */}
            <div className="booking-list">
              {/* BUDGET */}
              {budget && (
                <section className="booking-card">
                  <h2>Ngân sách chuyến đi</h2>
                  <dl className="booking-definition">
                    <div>
                      <dt>Ngân sách dự kiến</dt>
                      <dd>{formatTripMoney(budget.budget, budget.currency)}</dd>
                    </div>
                    <div>
                      <dt>Tổng ước tính hoạt động</dt>
                      <dd>{formatTripMoney(budget.estimatedCost, budget.currency)}</dd>
                    </div>
                    <div>
                      <dt>Chi phí thực tế đã ghi nhận</dt>
                      <dd>
                        {formatTripMoney(budget.actualCost, budget.currency)}
                        {budget.missingActualCosts > 0 && (
                          <span className="booking-meta">
                            {" "}
                            ({budget.missingActualCosts} hoạt động chưa nhập chi phí thực tế)
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt>Còn lại so với ngân sách</dt>
                      <dd className={budget.overBudget ? "trip-over-budget" : ""}>
                        {formatTripMoney(budget.remainingBudget, budget.currency)}
                        {budget.overBudget && " (Vượt ngân sách)"}
                      </dd>
                    </div>
                    <div>
                      <dt>Tổng booking đã liên kết</dt>
                      <dd>
                        {formatTripMoney(budget.linkedBookingAmount, budget.currency)}
                        <span className="booking-meta">
                          {" "}
                          (Theo dõi riêng, không cộng vào ước tính hoạt động)
                        </span>
                      </dd>
                    </div>
                  </dl>
                </section>
              )}

              {/* LINKED BOOKINGS */}
              <section className="booking-card">
                <h2>Booking đã liên kết</h2>
                {!trip.bookings.length ? (
                  <p className="booking-meta">Chưa có booking nào được liên kết.</p>
                ) : (
                  <div className="trip-linked-list">
                    {trip.bookings.map(({ booking }) => (
                      <article className="trip-linked-card" key={booking.id}>
                        <div className="booking-row-top">
                          <Link href={`/bookings/${booking.id}`}>
                            <strong>{booking.booking_code}</strong>
                          </Link>
                          <span className={`booking-status status-${booking.status.toLowerCase()}`}>
                            {bookingStatuses[booking.status] ?? booking.status}
                          </span>
                        </div>
                        {booking.items.map((bi) => (
                          <p className="booking-meta" key={bi.id}>
                            {bi.service_name} · {formatTripDate(bi.start_date)} –{" "}
                            {formatTripDate(bi.end_date)}
                          </p>
                        ))}
                        <div className="booking-row-top">
                          <strong>{formatTripMoney(booking.total_amount, booking.currency)}</strong>
                          {canEdit && (
                            <button
                              type="button"
                              className="button secondary trip-danger-btn"
                              disabled={busy}
                              onClick={() => handleUnlinkBooking(booking.id)}
                            >
                              Gỡ liên kết
                            </button>
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                )}

                {canEdit && (
                  <form className="trip-subform" onSubmit={handleLinkBooking}>
                    <label>
                      Liên kết đơn đặt dịch vụ của bạn
                      <select
                        value={selectedBookingId}
                        onChange={(e) => setSelectedBookingId(e.target.value)}
                        disabled={busy || !linkableBookings.length}
                      >
                        <option value="">
                          {linkableBookings.length
                            ? "Chọn đơn đặt dịch vụ…"
                            : "Không có đơn khả dụng để liên kết"}
                        </option>
                        {linkableBookings.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.booking_code} · {b.items[0]?.service_name ?? "Dịch vụ"} (
                            {formatTripMoney(b.total_amount, b.currency)})
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="submit"
                      className="button secondary"
                      disabled={busy || !selectedBookingId}
                    >
                      Liên kết booking
                    </button>
                    <p className="booking-meta">
                      Chỉ liên kết đơn của chính bạn, không bị hủy và có ngày nằm trong lịch trình chuyến đi.
                    </p>
                  </form>
                )}
              </section>

              {/* MEMBERS & PERMISSIONS */}
              <section className="booking-card">
                <h2>Thành viên &amp; Quyền</h2>
                <p className="booking-meta">
                  OWNER: toàn quyền · EDITOR: sửa lịch trình &amp; liên kết booking · VIEWER: chỉ xem
                </p>
                <ul className="trip-members-list">
                  {trip.members.map((member) => (
                    <li className="trip-member-row" key={member.user_id}>
                      <div>
                        <strong>{member.user.full_name}</strong>
                        {member.user.email && (
                          <span className="booking-meta"> · {member.user.email}</span>
                        )}
                        <p className="booking-meta">
                          Tham gia: {formatTripDate(member.joined_at)}
                        </p>
                      </div>
                      <div className="trip-member-actions">
                        {isOwner && member.role !== "OWNER" ? (
                          <>
                            <select
                              aria-label={`Quyền của ${member.user.full_name}`}
                              value={member.role}
                              disabled={busy}
                              onChange={(e) =>
                                handleUpdateMemberRole(
                                  member.user_id,
                                  e.target.value as "EDITOR" | "VIEWER",
                                )
                              }
                            >
                              <option value="EDITOR">Biên tập (EDITOR)</option>
                              <option value="VIEWER">Chỉ xem (VIEWER)</option>
                            </select>
                            <button
                              type="button"
                              className="button secondary trip-danger-btn"
                              disabled={busy}
                              aria-label={`Xóa thành viên ${member.user.full_name}`}
                              onClick={() =>
                                handleRemoveMember(member.user_id, member.user.full_name)
                              }
                            >
                              <Icon name="delete" size={16} />
                            </button>
                          </>
                        ) : (
                          <span className="trip-role-badge">
                            {tripRoles[member.role] ?? member.role}
                          </span>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>

                {isOwner && (
                  <form className="trip-subform" onSubmit={handleAddMember}>
                    <h3>Thêm thành viên</h3>
                    <label>
                      Email (hoặc ID người dùng)
                      <input
                        type="text"
                        value={memberIdentity}
                        onChange={(e) => setMemberIdentity(e.target.value)}
                        placeholder="email@tripmate.vn hoặc ID"
                        disabled={busy}
                      />
                    </label>
                    <label>
                      Vai trò
                      <select
                        value={memberRole}
                        onChange={(e) => setMemberRole(e.target.value as "EDITOR" | "VIEWER")}
                        disabled={busy}
                      >
                        <option value="EDITOR">Biên tập (EDITOR)</option>
                        <option value="VIEWER">Chỉ xem (VIEWER)</option>
                      </select>
                    </label>
                    <button type="submit" className="button primary" disabled={busy}>
                      Thêm thành viên
                    </button>
                  </form>
                )}
              </section>
            </div>
          </div>
        </>
      ) : null}

      {/* AUTH DIALOG */}
      <dialog
        ref={authDialog}
        className="tm-dialog auth-dialog"
        aria-label="Đăng nhập để quản lý chuyến đi"
        onClose={() => {
          setAuthOpen(false);
          loginTrigger.current?.focus();
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) authDialog.current?.close();
        }}
      >
        {authOpen && <AuthEntry onClose={() => authDialog.current?.close()} />}
      </dialog>

      {/* EDIT TRIP DIALOG */}
      <dialog
        ref={editTripDialog}
        className="tm-dialog trip-dialog"
        aria-labelledby="edit-trip-title"
        onClose={() => setEditTripOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) editTripDialog.current?.close();
        }}
      >
        {editTripOpen && (
          <form className="trip-form" onSubmit={handleUpdateTrip}>
            <div className="trip-dialog-head">
              <h2 id="edit-trip-title">Sửa thông tin chuyến đi</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng"
                onClick={() => editTripDialog.current?.close()}
              >
                <Icon name="close" size={20} />
              </button>
            </div>
            {tripFormError && (
              <p className="booking-error" role="alert">
                {tripFormError}
              </p>
            )}
            <label>
              Tên chuyến đi *
              <input
                required
                maxLength={150}
                value={tripTitle}
                onChange={(e) => setTripTitle(e.target.value)}
              />
            </label>
            <div className="trip-form-grid">
              <label>
                Điểm đến
                <select value={tripDestId} onChange={(e) => setTripDestId(e.target.value)}>
                  <option value="">Không chọn cụ thể</option>
                  {destinations.map((dest) => (
                    <option key={dest.id} value={dest.id}>
                      {dest.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Trạng thái
                <select
                  value={tripStatus}
                  onChange={(e) => setTripStatus(e.target.value as TripStatus)}
                >
                  <option value="DRAFT">Bản nháp</option>
                  <option value="PLANNED">Đã lên kế hoạch</option>
                  <option value="COMPLETED">Hoàn tất</option>
                </select>
              </label>
              <label>
                Từ ngày *
                <input
                  type="date"
                  required
                  value={tripStart}
                  onChange={(e) => setTripStart(e.target.value)}
                />
              </label>
              <label>
                Đến ngày *
                <input
                  type="date"
                  required
                  min={tripStart || undefined}
                  value={tripEnd}
                  onChange={(e) => setTripEnd(e.target.value)}
                />
              </label>
              <label>
                Ngân sách dự kiến (VND)
                <input
                  type="text"
                  inputMode="decimal"
                  value={tripBudgetInput}
                  onChange={(e) => setTripBudgetInput(e.target.value)}
                />
              </label>
            </div>
            <label>
              Mô tả / Ghi chú
              <textarea
                rows={3}
                maxLength={5000}
                value={tripDesc}
                onChange={(e) => setTripDesc(e.target.value)}
              />
            </label>
            <div className="booking-actions">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => editTripDialog.current?.close()}
              >
                Hủy
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Đang lưu…" : "Lưu thay đổi"}
              </button>
            </div>
          </form>
        )}
      </dialog>

      {/* DELETE TRIP DIALOG */}
      <dialog
        ref={deleteTripDialog}
        className="tm-dialog booking-cancel-dialog"
        aria-labelledby="delete-trip-title"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <h2 id="delete-trip-title">Xóa chuyến đi?</h2>
        <p>
          Chuyến đi <strong>{trip?.title}</strong> cùng toàn bộ lịch trình và danh sách thành viên
          sẽ bị xóa vĩnh viễn. Các đơn đặt dịch vụ (booking) vẫn được giữ nguyên.
        </p>
        <div className="booking-actions">
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={() => deleteTripDialog.current?.close()}
          >
            Giữ lại
          </button>
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={handleDeleteTrip}
          >
            {busy ? "Đang xóa…" : "Xác nhận xóa"}
          </button>
        </div>
      </dialog>

      {/* ADD DAY DIALOG */}
      <dialog
        ref={addDayDialog}
        className="tm-dialog trip-dialog"
        aria-labelledby="add-day-title"
        onClose={() => setAddDayOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) addDayDialog.current?.close();
        }}
      >
        {addDayOpen && (
          <form className="trip-form" onSubmit={handleAddDay}>
            <div className="trip-dialog-head">
              <h2 id="add-day-title">Thêm ngày vào lịch trình</h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng"
                onClick={() => addDayDialog.current?.close()}
              >
                <Icon name="close" size={20} />
              </button>
            </div>
            {dayFormError && (
              <p className="booking-error" role="alert">
                {dayFormError}
              </p>
            )}
            <label>
              Chọn ngày *
              <select value={newDayDate} onChange={(e) => setNewDayDate(e.target.value)} required>
                {missingDates.map((d) => (
                  <option key={d} value={d}>
                    {formatTripDate(d)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Ghi chú ngày
              <textarea
                rows={2}
                maxLength={5000}
                value={newDayNote}
                onChange={(e) => setNewDayNote(e.target.value)}
                placeholder="Ghi chú chung cho ngày này…"
              />
            </label>
            <div className="booking-actions">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => addDayDialog.current?.close()}
              >
                Hủy
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Đang thêm…" : "Thêm ngày"}
              </button>
            </div>
          </form>
        )}
      </dialog>

      {/* ADD / EDIT ACTIVITY DIALOG */}
      <dialog
        ref={itemDialog}
        className="tm-dialog trip-dialog"
        aria-labelledby="item-dialog-title"
        onClose={() => setItemDialogState(null)}
        onClick={(e) => {
          if (e.target === e.currentTarget) itemDialog.current?.close();
        }}
      >
        {itemDialogState && (
          <form className="trip-form" onSubmit={handleSaveItem}>
            <div className="trip-dialog-head">
              <h2 id="item-dialog-title">
                {itemDialogState.mode === "create" ? "Thêm hoạt động" : "Sửa hoạt động"}
              </h2>
              <button
                type="button"
                className="icon-button"
                aria-label="Đóng"
                onClick={() => itemDialog.current?.close()}
              >
                <Icon name="close" size={20} />
              </button>
            </div>
            {itemFormError && (
              <p className="booking-error" role="alert">
                {itemFormError}
              </p>
            )}

            <div className="trip-place-picker">
              <div className="trip-place-picker-head">
                <strong>Chọn địa điểm từ TripMate (không bắt buộc)</strong>
                {itemPlaceId && (
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => {
                      setItemPlaceId(null);
                      setItemPlaceName("");
                    }}
                  >
                    Bỏ liên kết địa điểm
                  </button>
                )}
              </div>
              {itemPlaceId && (
                <p className="booking-meta">
                  Đang chọn: <strong>{itemPlaceName || `Địa điểm #${itemPlaceId}`}</strong>
                </p>
              )}
              <div className="trip-place-search-bar">
                <input
                  type="search"
                  placeholder="Tìm khách sạn, nhà hàng, điểm tham quan…"
                  value={placeQuery}
                  onChange={(e) => setPlaceQuery(e.target.value)}
                />
                <select
                  value={placeKind}
                  onChange={(e) => {
                    setPlaceKind(e.target.value);
                    void searchPlaces(placeQuery, e.target.value);
                  }}
                >
                  <option value="">Tất cả loại</option>
                  <option value="HOTEL">Khách sạn</option>
                  <option value="RESTAURANT">Nhà hàng</option>
                  <option value="ATTRACTION">Điểm tham quan</option>
                </select>
                <button
                  type="button"
                  className="button secondary"
                  disabled={placeSearching}
                  onClick={() => void searchPlaces(placeQuery, placeKind)}
                >
                  Tìm
                </button>
                <button
                  type="button"
                  className="button secondary"
                  disabled={placeSearching}
                  onClick={() => void loadFavoritePlaces()}
                >
                  <Icon name="favorite" size={16} /> Đã lưu
                </button>
              </div>
              {placeResults.length > 0 && (
                <ul className="trip-place-results">
                  {placeResults.map((place) => (
                    <li key={place.id}>
                      <button
                        type="button"
                        className={itemPlaceId === place.id ? "is-selected" : ""}
                        onClick={() => {
                          setItemPlaceId(place.id);
                          setItemPlaceName(place.name);
                          if (!itemTitle.trim()) setItemTitle(place.name);
                        }}
                      >
                        <span>{place.name}</span>
                        <span className="booking-meta">
                          {placeKinds[place.kind] ?? place.kind}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <label>
              Tên hoạt động *
              <input
                required
                maxLength={150}
                value={itemTitle}
                onChange={(e) => setItemTitle(e.target.value)}
                placeholder="Ví dụ: Tham quan Bà Nà Hills"
              />
            </label>
            <div className="trip-form-grid">
              <label>
                Giờ bắt đầu
                <input
                  type="time"
                  value={itemStartTime}
                  onChange={(e) => setItemStartTime(e.target.value)}
                />
              </label>
              <label>
                Giờ kết thúc
                <input
                  type="time"
                  value={itemEndTime}
                  onChange={(e) => setItemEndTime(e.target.value)}
                />
              </label>
              <label>
                Chi phí ước tính (VND)
                <input
                  type="text"
                  inputMode="decimal"
                  value={itemEstCost}
                  onChange={(e) => setItemEstCost(e.target.value)}
                />
              </label>
              <label>
                Chi phí thực tế (VND)
                <input
                  type="text"
                  inputMode="decimal"
                  value={itemActCost}
                  onChange={(e) => setItemActCost(e.target.value)}
                  placeholder="Để trống nếu chưa có"
                />
              </label>
            </div>
            <label>
              Ghi chú
              <textarea
                rows={2}
                maxLength={5000}
                value={itemNote}
                onChange={(e) => setItemNote(e.target.value)}
              />
            </label>
            <div className="booking-actions">
              <button
                type="button"
                className="button secondary"
                disabled={busy}
                onClick={() => itemDialog.current?.close()}
              >
                Hủy
              </button>
              <button type="submit" className="button primary" disabled={busy}>
                {busy ? "Đang lưu…" : "Lưu hoạt động"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </main>
  );
}
