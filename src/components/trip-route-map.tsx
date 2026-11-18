"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client-api";
import {
  estimateRoadLeg,
  formatDistanceKm,
  formatTravelDuration,
  formatTripDate,
  googleMapsDirectionsUrl,
  googleMapsEmbedUrl,
  googleMapsPlaceUrl,
  minutesToTime,
  parseCoordinates,
  placeKinds,
  type Coordinates,
  type RouteLegEstimate,
  type TripDay,
} from "@/lib/trip-display";
import { Icon } from "./ui/icon";

type MappedStop = {
  key: string;
  itemId: number;
  dayId: number;
  dayNumber: number;
  dayDate: string;
  stopOrderInDay: number;
  globalOrder: number;
  label: string;
  title: string;
  timeRange: string;
  placeId: number;
  placeName: string;
  placeKind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  address: string | null;
  coords: Coordinates;
  xPct: number;
  yPct: number;
};

type MappedLeg = {
  id: string;
  dayId: number;
  dayNumber: number;
  from: MappedStop;
  to: MappedStop;
  estimate: RouteLegEstimate;
  directionsUrl: string;
};

function servicePath(kind: "HOTEL" | "RESTAURANT" | "ATTRACTION", id: number): string {
  const seg = kind === "HOTEL" ? "hotels" : kind === "RESTAURANT" ? "restaurants" : "attractions";
  return `/services/${seg}/${id}`;
}

function projectStops(
  rawStops: Omit<MappedStop, "xPct" | "yPct">[],
): { stops: MappedStop[]; spanKm: number; center: Coordinates | null } {
  if (!rawStops.length) return { stops: [], spanKm: 0, center: null };

  const lats = rawStops.map((s) => s.coords.lat);
  const lngs = rawStops.map((s) => s.coords.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const centerLat = (minLat + maxLat) / 2;
  const centerLng = (minLng + maxLng) / 2;

  const cosLat = Math.max(0.2, Math.cos((centerLat * Math.PI) / 180));
  const rawLatSpan = maxLat - minLat;
  const rawLngSpan = (maxLng - minLng) * cosLat;
  const maxSpanDeg = Math.max(rawLatSpan, rawLngSpan, 0.008);
  const spanKm = Math.max(0.8, maxSpanDeg * 111.32);

  const padPct = 14;
  const usablePct = 100 - padPct * 2;

  const stops: MappedStop[] = rawStops.map((stop, idx) => {
    if (rawStops.length === 1 || (rawLatSpan < 0.0002 && rawLngSpan < 0.0002)) {
      const angle = (idx / Math.max(1, rawStops.length)) * Math.PI * 2;
      const radius = rawStops.length === 1 ? 0 : 12;
      return {
        ...stop,
        xPct: 50 + Math.cos(angle) * radius,
        yPct: 50 + Math.sin(angle) * radius,
      };
    }
    const normX = ((stop.coords.lng - centerLng) * cosLat) / maxSpanDeg + 0.5;
    const normY = 0.5 - (stop.coords.lat - centerLat) / maxSpanDeg;
    return {
      ...stop,
      xPct: Math.min(90, Math.max(10, padPct + normX * usablePct)),
      yPct: Math.min(88, Math.max(12, padPct + normY * usablePct)),
    };
  });

  return { stops, spanKm, center: { lat: centerLat, lng: centerLng } };
}

export function TripRouteMap({
  days,
  destinationName,
}: {
  days: TripDay[];
  destinationName?: string | null;
}) {
  const [selectedDayId, setSelectedDayId] = useState<number | "ALL">("ALL");
  const [selectedStopKey, setSelectedStopKey] = useState<string | null>(null);
  const [showGoogleEmbed, setShowGoogleEmbed] = useState(false);

  const visibleDays =
    selectedDayId === "ALL" ? days : days.filter((d) => d.id === selectedDayId);

  const allItemsCount = visibleDays.reduce((sum, d) => sum + d.items.length, 0);

  const rawStops: Omit<MappedStop, "xPct" | "yPct">[] = [];
  let globalIdx = 0;

  for (const day of visibleDays) {
    let dayStopIdx = 0;
    for (const item of day.items) {
      const coords = parseCoordinates(item.place?.latitude, item.place?.longitude);
      if (!item.place || !coords) continue;
      dayStopIdx += 1;
      globalIdx += 1;
      const timeRange =
        item.start_minute != null && item.end_minute != null
          ? `${minutesToTime(item.start_minute)} – ${minutesToTime(item.end_minute)}`
          : "";
      rawStops.push({
        key: `${day.id}:${item.id}`,
        itemId: item.id,
        dayId: day.id,
        dayNumber: day.day_number,
        dayDate: day.trip_date,
        stopOrderInDay: dayStopIdx,
        globalOrder: globalIdx,
        label: selectedDayId === "ALL" ? `N${day.day_number}.${dayStopIdx}` : `${dayStopIdx}`,
        title: item.title,
        timeRange,
        placeId: item.place.id,
        placeName: item.place.name,
        placeKind: item.place.kind,
        address: item.place.address_full ?? null,
        coords,
      });
    }
  }

  const { stops, spanKm, center } = projectStops(rawStops);

  const legs: MappedLeg[] = [];
  for (const day of visibleDays) {
    const dayStops = stops.filter((s) => s.dayId === day.id);
    for (let i = 0; i < dayStops.length - 1; i++) {
      const from = dayStops[i];
      const to = dayStops[i + 1];
      const estimate = estimateRoadLeg(from.coords, to.coords);
      const directionsUrl =
        googleMapsDirectionsUrl([from.coords, to.coords]) ??
        googleMapsPlaceUrl({ lat: to.coords.lat, lng: to.coords.lng, name: to.placeName });
      legs.push({
        id: `${from.key}->${to.key}`,
        dayId: day.id,
        dayNumber: day.day_number,
        from,
        to,
        estimate,
        directionsUrl,
      });
    }
  }

  const totalRoadKm = legs.reduce((sum, l) => sum + l.estimate.roadKm, 0);
  const totalMinutes = legs.reduce((sum, l) => sum + l.estimate.durationMinutes, 0);

  const activeStop =
    stops.find((s) => s.key === selectedStopKey) ?? stops[0] ?? null;

  const activeNextLeg = activeStop
    ? legs.find((l) => l.from.key === activeStop.key)
    : undefined;

  const fullRouteDirectionsUrl = googleMapsDirectionsUrl(stops.map((s) => s.coords));

  const embedUrl = activeStop
    ? googleMapsEmbedUrl({
      lat: activeStop.coords.lat,
      lng: activeStop.coords.lng,
      zoom: 15,
    })
    : center
      ? googleMapsEmbedUrl({
        lat: center.lat,
        lng: center.lng,
        zoom: 13,
      })
      : googleMapsEmbedUrl({ query: destinationName || "Việt Nam", zoom: 12 });

  return (
    <section className="booking-card trip-map-section" aria-labelledby="trip-map-heading">
      <div className="booking-row-top">
        <div>
          <h2 id="trip-map-heading">Bản đồ &amp; Lộ trình di chuyển</h2>
          <p className="booking-meta">
            Hiển thị vị trí các địa điểm trong lịch trình, ước tính khoảng cách và thời gian di chuyển giữa các điểm dừng.
          </p>
        </div>
        {fullRouteDirectionsUrl && (
          <a
            className="button secondary"
            href={fullRouteDirectionsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="itinerary" size={18} /> Chỉ đường toàn tuyến
            <Icon name="external" size={16} />
          </a>
        )}
      </div>

      {/* Day filter pills */}
      {days.length > 0 && (
        <div className="trip-map-day-tabs" role="tablist" aria-label="Lọc bản đồ theo ngày">
          <button
            type="button"
            role="tab"
            aria-selected={selectedDayId === "ALL"}
            className={`trip-map-tab ${selectedDayId === "ALL" ? "is-active" : ""}`}
            onClick={() => setSelectedDayId("ALL")}
          >
            Toàn chuyến đi ({days.length} ngày)
          </button>
          {days.map((day) => {
            const coordCount = day.items.filter((i) =>
              Boolean(parseCoordinates(i.place?.latitude, i.place?.longitude)),
            ).length;
            return (
              <button
                key={day.id}
                type="button"
                role="tab"
                aria-selected={selectedDayId === day.id}
                className={`trip-map-tab ${selectedDayId === day.id ? "is-active" : ""}`}
                onClick={() => setSelectedDayId(day.id)}
              >
                Ngày {day.day_number} ({formatTripDate(day.trip_date).slice(0, 5)} · {coordCount} điểm)
              </button>
            );
          })}
        </div>
      )}

      {/* Route summary KPIs */}
      <div className="trip-map-kpis">
        <div className="trip-map-kpi">
          <span className="trip-map-kpi-label">Điểm có tọa độ</span>
          <strong>
            {stops.length} / {allItemsCount} hoạt động
          </strong>
        </div>
        <div className="trip-map-kpi">
          <span className="trip-map-kpi-label">Số chặng di chuyển</span>
          <strong>{legs.length} chặng</strong>
        </div>
        <div className="trip-map-kpi">
          <span className="trip-map-kpi-label">Tổng quãng đường dự kiến</span>
          <strong>{legs.length ? `~${formatDistanceKm(totalRoadKm)}` : "0 km"}</strong>
        </div>
        <div className="trip-map-kpi">
          <span className="trip-map-kpi-label">Thời gian di chuyển dự kiến</span>
          <strong>{legs.length ? `~${formatTravelDuration(totalMinutes)}` : "0 phút"}</strong>
        </div>
      </div>

      {!stops.length ? (
        <div className="trip-map-empty">
          <p className="booking-meta">
            Chưa có hoạt động nào gắn địa điểm có tọa độ GPS trong phạm vi đang chọn. Khi thêm hoặc sửa hoạt động, hãy chọn địa điểm từ danh mục TripMate để hiển thị vị trí và tính khoảng cách di chuyển.
          </p>
        </div>
      ) : (
        <>
          {/* Interactive coordinate map canvas */}
          <div className="trip-map-canvas-wrap">
            <div className="trip-map-canvas-bar">
              <span className="trip-map-canvas-title">
                <Icon name="explore" size={16} /> Sơ đồ tọa độ điểm dừng ({stops.length} vị trí)
              </span>
              <div className="trip-map-legend">
                <span className="trip-map-legend-item kind-hotel">Khách sạn</span>
                <span className="trip-map-legend-item kind-restaurant">Nhà hàng</span>
                <span className="trip-map-legend-item kind-attraction">Điểm tham quan</span>
              </div>
            </div>

            <div
              className="trip-map-canvas"
              role="region"
              aria-label="Sơ đồ tọa độ các địa điểm trong lịch trình"
            >
              <div className="trip-map-compass" aria-hidden="true">
                Bắc ↑
              </div>
              <div className="trip-map-scale" aria-hidden="true">
                Khung tọa độ ~{formatDistanceKm(spanKm)}
              </div>

              {/* Route lines between consecutive stops in the same day */}
              {legs.map((leg) => {
                const dx = leg.to.xPct - leg.from.xPct;
                const dy = leg.to.yPct - leg.from.yPct;
                const lengthPct = Math.hypot(dx, dy);
                const angleDeg = (Math.atan2(dy, dx) * 180) / Math.PI;
                const midX = (leg.from.xPct + leg.to.xPct) / 2;
                const midY = (leg.from.yPct + leg.to.yPct) / 2;
                return (
                  <div key={leg.id} aria-hidden="true">
                    <div
                      className="trip-map-segment"
                      style={{
                        left: `${leg.from.xPct}%`,
                        top: `${leg.from.yPct}%`,
                        width: `${lengthPct}%`,
                        transform: `rotate(${angleDeg}deg)`,
                      }}
                    />
                    {leg.estimate.roadKm > 0 && lengthPct > 10 && (
                      <span
                        className="trip-map-segment-badge"
                        style={{
                          left: `${midX}%`,
                          top: `${midY}%`,
                        }}
                      >
                        ~{formatDistanceKm(leg.estimate.roadKm)}
                      </span>
                    )}
                  </div>
                );
              })}

              {/* Stop markers */}
              {stops.map((stop) => {
                const isSelected = activeStop?.key === stop.key;
                return (
                  <button
                    key={stop.key}
                    type="button"
                    className={`trip-map-pin kind-${stop.placeKind.toLowerCase()} ${isSelected ? "is-selected" : ""
                      }`}
                    style={{
                      left: `${stop.xPct}%`,
                      top: `${stop.yPct}%`,
                    }}
                    aria-label={`Điểm dừng ${stop.label}: ${stop.title} (${stop.placeName})`}
                    aria-pressed={isSelected}
                    onClick={() => setSelectedStopKey(stop.key)}
                  >
                    <span className="trip-map-pin-number">{stop.label}</span>
                    <span className="trip-map-pin-caption">{stop.placeName}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active stop details card */}
          {activeStop && (
            <article className="trip-map-active-card" aria-live="polite">
              <div className="booking-row-top">
                <div>
                  <span className="trip-place-pill">
                    Điểm dừng #{activeStop.label} · Ngày {activeStop.dayNumber} (
                    {formatTripDate(activeStop.dayDate)}) ·{" "}
                    {placeKinds[activeStop.placeKind] ?? activeStop.placeKind}
                  </span>
                  <h3>{activeStop.title}</h3>
                  <p className="booking-meta">
                    <Icon name="place" size={16} /> <strong>{activeStop.placeName}</strong>
                    {activeStop.address ? ` — ${activeStop.address}` : ""}
                  </p>
                  <p className="booking-meta">
                    Tọa độ GPS: {activeStop.coords.lat.toFixed(5)},{" "}
                    {activeStop.coords.lng.toFixed(5)}
                    {activeStop.timeRange ? ` · Khung giờ: ${activeStop.timeRange}` : ""}
                  </p>
                </div>
                <div className="trip-map-active-actions">
                  <Link
                    className="button secondary"
                    href={servicePath(activeStop.placeKind, activeStop.placeId)}
                  >
                    Xem dịch vụ
                  </Link>
                  <a
                    className="button secondary"
                    href={googleMapsPlaceUrl({
                      lat: activeStop.coords.lat,
                      lng: activeStop.coords.lng,
                      name: activeStop.placeName,
                      address: activeStop.address,
                    })}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <Icon name="place" size={16} /> Google Maps
                    <Icon name="external" size={16} />
                  </a>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => setShowGoogleEmbed((v) => !v)}
                  >
                    {showGoogleEmbed ? "Ẩn bản đồ nhúng" : "Bản đồ Google nhúng"}
                  </button>
                </div>
              </div>

              {activeNextLeg && (
                <div className="trip-map-next-leg">
                  <span>
                    <Icon name="itinerary" size={16} /> Chặng tiếp theo tới{" "}
                    <strong>{activeNextLeg.to.placeName}</strong>: đường bộ ước tính{" "}
                    <strong>~{formatDistanceKm(activeNextLeg.estimate.roadKm)}</strong> (đường
                    chim bay {formatDistanceKm(activeNextLeg.estimate.straightKm)}) · khoảng{" "}
                    <strong>{formatTravelDuration(activeNextLeg.estimate.durationMinutes)}</strong>
                  </span>
                  <a
                    className="text-link"
                    href={activeNextLeg.directionsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Chỉ đường chặng này <Icon name="external" size={16} />
                  </a>
                </div>
              )}

              {showGoogleEmbed && (
                <div className="trip-map-embed-frame">
                  <iframe
                    title={`Bản đồ Google Maps: ${activeStop.placeName}`}
                    src={embedUrl}
                    loading="lazy"
                    referrerPolicy="no-referrer-when-downgrade"
                  />
                </div>
              )}
            </article>
          )}

          {/* Detailed route legs table */}
          {legs.length > 0 && (
            <div className="trip-map-legs">
              <h3>Chi tiết các chặng di chuyển ({legs.length} chặng)</h3>
              <ol className="trip-map-legs-list">
                {legs.map((leg, idx) => (
                  <li key={leg.id} className="trip-map-leg-row">
                    <div className="trip-map-leg-main">
                      <span className="trip-time-pill">
                        Chặng {idx + 1} · Ngày {leg.dayNumber}
                      </span>
                      <div className="trip-map-leg-places">
                        <button
                          type="button"
                          className="trip-map-stop-link"
                          onClick={() => setSelectedStopKey(leg.from.key)}
                        >
                          {leg.from.label}. {leg.from.placeName}
                        </button>
                        <Icon name="forward" size={16} />
                        <button
                          type="button"
                          className="trip-map-stop-link"
                          onClick={() => setSelectedStopKey(leg.to.key)}
                        >
                          {leg.to.label}. {leg.to.placeName}
                        </button>
                      </div>
                    </div>
                    <div className="trip-map-leg-metrics">
                      <span>
                        Ước tính: <strong>~{formatDistanceKm(leg.estimate.roadKm)}</strong> ·{" "}
                        <strong>~{formatTravelDuration(leg.estimate.durationMinutes)}</strong>
                      </span>
                      <a
                        className="text-link"
                        href={leg.directionsUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        Chỉ đường <Icon name="external" size={16} />
                      </a>
                    </div>
                  </li>
                ))}
              </ol>
              <p className="booking-meta">
                Quãng đường đường bộ được ước tính từ tọa độ GPS thực tế của địa điểm (hệ số 1,28× so với khoảng cách Haversine; tốc độ trung bình 20–45 km/h). Nhấn &ldquo;Chỉ đường&rdquo; để xem lộ trình giao thông thời gian thực trên Google Maps.
              </p>
            </div>
          )}
        </>
      )}
    </section>
  );
}

type NearbyPlaceRaw = {
  id: number;
  name: string;
  kind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  address_full: string | null;
  latitude: string | number | null;
  longitude: string | number | null;
};

type NearbyPlaceRow = NearbyPlaceRaw & {
  roadKm: number | null;
  durationMinutes: number | null;
  href: string;
};

export function ServiceMiniMapCard({
  name,
  address,
  destinationName,
  latitude,
  longitude,
}: {
  name: string;
  address: string | null;
  destinationName?: string | null;
  latitude?: string | number | null;
  longitude?: string | number | null;
}) {
  const coords = parseCoordinates(latitude, longitude);
  const embedUrl = googleMapsEmbedUrl({
    lat: coords?.lat,
    lng: coords?.lng,
    query: [name, address, destinationName].filter(Boolean).join(", "),
    zoom: 15,
  });

  return (
    <aside className="booking-card bento-minimap-card" aria-label="Bản đồ thu nhỏ">
      <div className="bento-minimap-frame">
        <iframe
          title={`Bản đồ thu nhỏ ${name}`}
          src={embedUrl}
          referrerPolicy="no-referrer-when-downgrade"
        />
        <a href="#service-location-title" className="bento-minimap-overlay-btn">
          <Icon name="map" size={16} />
          <span>Mở bản đồ lớn</span>
        </a>
      </div>
      <div className="bento-minimap-body">
        <div className="bento-minimap-head">
          <strong>Vị trí dịch vụ</strong>
          {destinationName ? (
            <span className="bento-minimap-dest">{destinationName}</span>
          ) : null}
        </div>
        <p className="bento-minimap-addr">
          <Icon name="place" size={16} />
          <span>{address ?? "Địa chỉ đang được cập nhật"}</span>
        </p>
        <a href="#service-location-title" className="text-link bento-minimap-link">
          Xem bản đồ &amp; địa điểm lân cận →
        </a>
      </div>
    </aside>
  );
}

export function ServiceLocationCard({
  placeId,
  destinationId,
  destinationName,
  name,
  address,
  latitude,
  longitude,
}: {
  placeId?: number;
  destinationId?: number | null;
  destinationName?: string | null;
  name: string;
  address: string | null;
  latitude?: string | number | null;
  longitude?: string | number | null;
}) {
  const [nearbyRaw, setNearbyRaw] = useState<NearbyPlaceRaw[]>([]);
  const coords = parseCoordinates(latitude, longitude);

  useEffect(() => {
    if (!destinationId) return;
    const controller = new AbortController();
    api<NearbyPlaceRaw[]>(`/api/places?destinationId=${destinationId}&limit=12`, {
      signal: controller.signal,
    })
      .then((rows) => {
        if (!controller.signal.aborted && Array.isArray(rows)) {
          setNearbyRaw(rows);
        }
      })
      .catch(() => {
        // Non-blocking enrichment; ignore transient nearby lookup failures.
      });
    return () => controller.abort();
  }, [destinationId]);

  const nearbyList = useMemo<NearbyPlaceRow[]>(() => {
    const filtered = nearbyRaw.filter((p) => p.id !== placeId);
    const enriched = filtered.map((p) => {
      const targetCoords = parseCoordinates(p.latitude, p.longitude);
      const leg = coords && targetCoords ? estimateRoadLeg(coords, targetCoords) : null;
      return {
        ...p,
        roadKm: leg ? leg.roadKm : null,
        durationMinutes: leg ? leg.durationMinutes : null,
        href: servicePath(p.kind, p.id),
      };
    });
    enriched.sort((a, b) => {
      if (a.roadKm != null && b.roadKm != null) return a.roadKm - b.roadKm;
      if (a.roadKm != null) return -1;
      if (b.roadKm != null) return 1;
      return a.id - b.id;
    });
    return enriched.slice(0, 5);
  }, [nearbyRaw, placeId, coords]);

  const placeUrl = googleMapsPlaceUrl({
    lat: coords?.lat,
    lng: coords?.lng,
    name,
    address,
  });

  const directionsUrl =
    coords != null
      ? `https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}&travelmode=driving`
      : `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(
        [name, address].filter(Boolean).join(", "),
      )}&travelmode=driving`;

  const embedUrl = googleMapsEmbedUrl({
    lat: coords?.lat,
    lng: coords?.lng,
    query: [name, address, destinationName].filter(Boolean).join(", "),
    zoom: 15,
  });

  return (
    <section
      className="booking-card service-location-card bento-location-card"
      aria-labelledby="service-location-title"
    >
      <div className="bento-location-head">
        <div className="bento-location-copy">
          <div className="bento-location-title-row">
            <h2 id="service-location-title">Vị trí &amp; Địa điểm lân cận</h2>
            {coords ? (
              <span className="bento-gps-pill">
                GPS: {coords.lat.toFixed(5)}, {coords.lng.toFixed(5)}
              </span>
            ) : null}
          </div>
          <p className="bento-location-address">
            <Icon name="place" size={16} />
            <span>{address ?? "Địa chỉ chi tiết đang được cập nhật"}</span>
          </p>
        </div>
        <div className="booking-actions bento-location-actions">
          <a
            className="button secondary"
            href={placeUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="place" size={16} /> Xem trên Google Maps
            <Icon name="external" size={16} />
          </a>
          <a
            className="button secondary"
            href={directionsUrl}
            target="_blank"
            rel="noopener noreferrer"
          >
            <Icon name="itinerary" size={16} /> Chỉ đường tới đây
            <Icon name="external" size={16} />
          </a>
        </div>
      </div>

      <div className="location-map-split">
        <div className="location-map-embed">
          <iframe
            title={`Bản đồ vị trí ${name}`}
            src={embedUrl}
            referrerPolicy="no-referrer-when-downgrade"
          />
        </div>

        <div className="location-nearby-panel">
          <div className="location-nearby-head">
            <h3>
              {destinationName
                ? `Địa điểm lân cận tại ${destinationName}`
                : "Địa điểm lân cận trên TripMate"}
            </h3>
            <span className="booking-meta">
              Dữ liệu địa điểm thực tế từ ứng dụng TripMate
            </span>
          </div>

          {nearbyList.length > 0 ? (
            <ul className="nearby-places-list">
              {nearbyList.map((item) => (
                <li key={item.id}>
                  <Link href={item.href} className="nearby-place-link">
                    <span className="nearby-place-icon" aria-hidden="true">
                      <Icon
                        name={
                          item.kind === "HOTEL"
                            ? "hotel"
                            : item.kind === "RESTAURANT"
                              ? "restaurant"
                              : "explore"
                        }
                        size={16}
                      />
                    </span>
                    <span className="nearby-place-info">
                      <strong>{item.name}</strong>
                      <span>
                        {placeKinds[item.kind]}
                        {item.roadKm != null
                          ? ` · ~${formatDistanceKm(item.roadKm)} (${formatTravelDuration(item.durationMinutes ?? 1)})`
                          : ""}
                      </span>
                    </span>
                    <Icon name="forward" size={16} />
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="nearby-places-empty">
              <p className="booking-meta">
                {coords
                  ? `Tọa độ tham chiếu (${coords.lat.toFixed(4)}, ${coords.lng.toFixed(4)}). Nhấn "Chỉ đường tới đây" để xem lộ trình giao thông thực tế.`
                  : "Nhấn \"Xem trên Google Maps\" hoặc \"Chỉ đường tới đây\" để tra cứu đường đi và tiện ích xung quanh."}
              </p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
