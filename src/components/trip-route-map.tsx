"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { api } from "@/lib/client-api";
import {
  cleanTripItemNote,
  estimateRoadLeg,
  formatDistanceKm,
  formatShortDuration,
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
import "./trip-route-map.css";

const TILE_SIZE = 256;
const MIN_ZOOM = 5;
const MAX_ZOOM = 18;
const roadRouteCache = new Map<string, Coordinates[]>();

type MappedStop = {
  key: string;
  itemId: number;
  dayId: number;
  dayNumber: number;
  dayDate: string;
  stopOrderInDay: number;
  label: string;
  title: string;
  note: string;
  timeRange: string;
  durationMinutes: number | null;
  placeId: number;
  placeName: string;
  placeKind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  address: string | null;
  imageUrl: string | null;
  coords: Coordinates;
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

type MapView = {
  center: Coordinates;
  zoom: number;
};

type PinPlacement =
  | "top"
  | "bottom"
  | "right"
  | "left"
  | "top-right"
  | "top-left"
  | "bottom-right"
  | "bottom-left";

type ProjectedStop = {
  stop: MappedStop;
  px: number;
  py: number;
  placement: PinPlacement;
  compact: boolean;
};

type Box = [number, number, number, number];

function legCacheKey(from: Coordinates, to: Coordinates): string {
  return `${from.lng.toFixed(5)},${from.lat.toFixed(5)};${to.lng.toFixed(5)},${to.lat.toFixed(5)}`;
}

function servicePath(kind: "HOTEL" | "RESTAURANT" | "ATTRACTION", id: number): string {
  const seg = kind === "HOTEL" ? "hotels" : kind === "RESTAURANT" ? "restaurants" : "attractions";
  return `/services/${seg}/${id}`;
}

function kindUpperLabel(kind: "HOTEL" | "RESTAURANT" | "ATTRACTION"): string {
  if (kind === "HOTEL") return "KHÁCH SẠN";
  if (kind === "RESTAURANT") return "NHÀ HÀNG";
  return "ĐIỂM THAM QUAN";
}

function summarizeStopSubtitle(stop: MappedStop): string | null {
  if (stop.title && stop.title.trim().toLowerCase() !== stop.placeName.trim().toLowerCase()) {
    return stop.title.trim();
  }
  const cleanNote = cleanTripItemNote(stop.note);
  if (!cleanNote) return null;
  const firstLine = cleanNote
    .split(/\r?\n/)
    .map((l) => l.trim())
    .find(Boolean);
  if (!firstLine) return null;
  const withoutPrefix = firstLine.replace(/^(?:Sáng|Chiều|Tối)\s*·\s*/i, "");
  return withoutPrefix.replace(/^Địa chỉ:\s*[^.]+\.\s*/i, "").trim() || null;
}

function lngToWorldX(lng: number, zoom: number): number {
  return ((lng + 180) / 360) * TILE_SIZE * 2 ** zoom;
}

function latToWorldY(lat: number, zoom: number): number {
  const sin = Math.min(0.9999, Math.max(-0.9999, Math.sin((lat * Math.PI) / 180)));
  return (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * TILE_SIZE * 2 ** zoom;
}

function worldXToLng(worldX: number, zoom: number): number {
  return (worldX / (TILE_SIZE * 2 ** zoom)) * 360 - 180;
}

function worldYToLat(worldY: number, zoom: number): number {
  const worldSize = TILE_SIZE * 2 ** zoom;
  const n = Math.PI - (2 * Math.PI * worldY) / worldSize;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

function computeFitView(stops: MappedStop[], width: number, height: number): MapView {
  if (!stops.length) {
    return { center: { lat: 16.047079, lng: 108.20623 }, zoom: 12 };
  }
  if (stops.length === 1) {
    return { center: stops[0].coords, zoom: 15 };
  }
  const lats = stops.map((s) => s.coords.lat);
  const lngs = stops.map((s) => s.coords.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const center: Coordinates = {
    lat: (minLat + maxLat) / 2,
    lng: (minLng + maxLng) / 2,
  };
  const usableW = Math.max(200, width - 170);
  const usableH = Math.max(160, height - 130);

  for (let z = 16; z >= 10; z--) {
    const spanX = Math.abs(lngToWorldX(maxLng, z) - lngToWorldX(minLng, z));
    const spanY = Math.abs(latToWorldY(minLat, z) - latToWorldY(maxLat, z));
    if (spanX <= usableW && spanY <= usableH) {
      return { center, zoom: z };
    }
  }
  return { center, zoom: 10 };
}

function computeScaleBar(lat: number, zoom: number): { widthPx: number; label: string } {
  const mpp = (156543.03392 * Math.cos((lat * Math.PI) / 180)) / 2 ** zoom;
  const steps = [50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000];
  for (const step of steps) {
    const widthPx = step / mpp;
    if (widthPx >= 46 && widthPx <= 115) {
      return {
        widthPx: Math.round(widthPx),
        label: step >= 1000 ? `${step / 1000} km` : `${step} m`,
      };
    }
  }
  return { widthPx: 72, label: "1 km" };
}

function labelBoxFor(
  px: number,
  py: number,
  placement: PinPlacement,
  isSelected: boolean,
  compact: boolean,
): Box {
    const w = isSelected ? 212 : compact ? 54 : 152;
    const h = isSelected ? 48 : compact ? 24 : 28;
    switch (placement) {
      case "top":
        return [px - w / 2, py - 12 - h, px + w / 2, py - 12];
      case "bottom":
        return [px - w / 2, py + 12, px + w / 2, py + 12 + h];
      case "right":
        return [px + 12, py - h / 2, px + 12 + w, py + h / 2];
      case "left":
        return [px - 12 - w, py - h / 2, px - 12, py + h / 2];
      case "top-right":
        return [px + 10, py - 10 - h, px + 10 + w, py - 10];
      case "top-left":
        return [px - 10 - w, py - 10 - h, px - 10, py - 10];
      case "bottom-right":
        return [px + 10, py + 10, px + 10 + w, py + 10 + h];
      case "bottom-left":
        return [px - 10 - w, py + 10, px - 10, py + 10 + h];
    }
  }

  function overlapArea(
    a: [number, number, number, number],
    b: [number, number, number, number],
  ): number {
    function overlapArea(a: Box, b: Box): number {
      const x = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
      const y = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
      return x * y;
    }

    function assignPinPlacements(
      points: { stop: MappedStop; px: number; py: number }[],
      selectedKey: string | null,
      width: number,
      height: number,
    ): ProjectedStop[] {
      const placedBoxes: [number, number, number, number][] = [];
      const candidates: PinPlacement[] = ["top", "right", "bottom", "left"];
): { projected: ProjectedStop[]; occupiedBoxes: Box[]; dotBoxes: Box[] } {
        const placedBoxes: Box[] = [];
        const dotBoxes: Box[] = points.map((pt) => [
          pt.px - 9,
          pt.py - 9,
          pt.px + 9,
          pt.py + 9,
        ]);
        const candidates: PinPlacement[] = [
          "top",
          "right",
          "bottom",
          "left",
          "top-right",
          "top-left",
          "bottom-right",
          "bottom-left",
        ];

        const ordered = [...points].sort((a, b) => {
          const aSel = a.stop.key === selectedKey ? 0 : 1;
          const bSel = b.stop.key === selectedKey ? 0 : 1;
          return aSel - bSel;
        });

        const placementByKey = new Map<string, PinPlacement>();
        for (const pt of ordered) {
          const isSel = pt.stop.key === selectedKey;
          const pickBest = (
            pt: { stop: MappedStop; px: number; py: number },
            isSel: boolean,
            compact: boolean,
          ) => {
            let bestPlacement: PinPlacement = "top";
            let bestPenalty = Number.POSITIVE_INFINITY;
            let bestScore = Number.POSITIVE_INFINITY;
            let bestOverlap = 0;

            for (const cand of candidates) {
              const box = labelBoxFor(pt.px, pt.py, cand, isSel);
              let penalty = 0;
              if (box[0] < 6) penalty += (6 - box[0]) * 80;
              if (box[2] > width - 6) penalty += (box[2] - (width - 6)) * 80;
              if (box[1] < 6) penalty += (6 - box[1]) * 80;
              if (box[3] > height - 6) penalty += (box[3] - (height - 6)) * 80;
              const box = labelBoxFor(pt.px, pt.py, cand, isSel, compact);
              let edgePenalty = 0;
              if (box[0] < 6) edgePenalty += (6 - box[0]) * 80;
              if (box[2] > width - 6) edgePenalty += (box[2] - (width - 6)) * 80;
              if (box[1] < 6) edgePenalty += (6 - box[1]) * 80;
              if (box[3] > height - 6) edgePenalty += (box[3] - (height - 6)) * 80;

              let overlap = 0;
              for (const other of placedBoxes) {
                penalty += overlapArea(box, other);
                overlap += overlapArea(box, other);
              }
              for (const dot of points) {
                if (dot.stop.key === pt.stop.key) continue;
                const dotBox: [number, number, number, number] = [
                  dot.px - 9,
                  dot.py - 9,
                  dot.px + 9,
                  dot.py + 9,
                ];
                penalty += overlapArea(box, dotBox) * 2;
                for (let i = 0; i < points.length; i++) {
                  if (points[i].stop.key === pt.stop.key) continue;
                  overlap += overlapArea(box, dotBoxes[i]) * 2;
                }
                if (penalty < bestPenalty) {
                  bestPenalty = penalty;

                  const score = edgePenalty + overlap;
                  if (score < bestScore) {
                    bestScore = score;
                    bestPlacement = cand;
                    bestOverlap = overlap;
                  }
                }
                placementByKey.set(pt.stop.key, bestPlacement);
                placedBoxes.push(labelBoxFor(pt.px, pt.py, bestPlacement, isSel));
                return { bestPlacement, bestOverlap };
              };

              const resultByKey = new Map<string, { placement: PinPlacement; compact: boolean }>();
              for (const pt of ordered) {
                const isSel = pt.stop.key === selectedKey;
                const full = pickBest(pt, isSel, false);
                if (!isSel && full.bestOverlap > 180) {
                  const mini = pickBest(pt, false, true);
                  resultByKey.set(pt.stop.key, { placement: mini.bestPlacement, compact: true });
                  placedBoxes.push(labelBoxFor(pt.px, pt.py, mini.bestPlacement, false, true));
                } else {
                  resultByKey.set(pt.stop.key, { placement: full.bestPlacement, compact: false });
                  placedBoxes.push(labelBoxFor(pt.px, pt.py, full.bestPlacement, isSel, false));
                }
              }

              return points.map((pt) => ({
                ...pt,
                placement: placementByKey.get(pt.stop.key) ?? "top",
              }));
              return {
                projected: points.map((pt) => {
                  const choice = resultByKey.get(pt.stop.key) ?? {
                    placement: "top" as PinPlacement,
                    compact: false,
                  };
                  return { ...pt, ...choice };
                }),
                occupiedBoxes: placedBoxes,
                dotBoxes,
              };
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
              const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
              const [roadRoutes, setRoadRoutes] = useState<Record<string, Coordinates[]>>({});
              const [viewportSize, setViewportSize] = useState({ width: 620, height: 430 });
              const [viewOverride, setViewOverride] = useState<(MapView & { scopeKey: string }) | null>(
                null,
              );
              const [isDragging, setIsDragging] = useState(false);

              const viewportRef = useRef<HTMLDivElement>(null);
              const dragRef = useRef<{
                pointerId: number;
                startX: number;
                startY: number;
                startCenterWorldX: number;
                startCenterWorldY: number;
                zoom: number;
              } | null>(null);

              useEffect(() => {
                const el = viewportRef.current;
                if (!el) return;
                const updateSize = () => {
                  const rect = el.getBoundingClientRect();
                  if (rect.width > 0 && rect.height > 0) {
                    setViewportSize({
                      width: Math.round(rect.width),
                      height: Math.round(rect.height),
                    });
                  }
                };
                updateSize();
                if (typeof ResizeObserver === "undefined") return;
                const ro = new ResizeObserver(updateSize);
                ro.observe(el);
                return () => ro.disconnect();
              }, []);

              const visibleDays = useMemo(
                () => (selectedDayId === "ALL" ? days : days.filter((d) => d.id === selectedDayId)),
                [days, selectedDayId],
              );

              const allItemsCount = visibleDays.reduce((sum, d) => sum + d.items.length, 0);

              const stops = useMemo<MappedStop[]>(() => {
                const list: MappedStop[] = [];
                for (const day of visibleDays) {
                  let dayStopIdx = 0;
                  for (const item of day.items) {
                    const coords = parseCoordinates(item.place?.latitude, item.place?.longitude);
                    if (!item.place || !coords) continue;
                    dayStopIdx += 1;
                    const hasTimes = item.start_minute != null && item.end_minute != null;
                    const timeRange = hasTimes
                      ? `${minutesToTime(item.start_minute)} – ${minutesToTime(item.end_minute)}`
                      : "";
                    const durationMinutes =
                      hasTimes && item.end_minute! > item.start_minute!
                        ? item.end_minute! - item.start_minute!
                        : null;
                    list.push({
                      key: `${day.id}:${item.id}`,
                      itemId: item.id,
                      dayId: day.id,
                      dayNumber: day.day_number,
                      dayDate: day.trip_date,
                      stopOrderInDay: dayStopIdx,
                      label: selectedDayId === "ALL" ? `N${day.day_number}.${dayStopIdx}` : `${dayStopIdx}`,
                      title: item.title,
                      note: item.note ?? "",
                      timeRange,
                      durationMinutes,
                      placeId: item.place.id,
                      placeName: item.place.name,
                      placeKind: item.place.kind,
                      address: item.place.address_full ?? null,
                      imageUrl: item.place.place_images?.[0]?.url ?? null,
                      coords,
                    });
                  }
                }
                return list;
              }, [visibleDays, selectedDayId]);

              const scopeKey = useMemo(
                () =>
                  `${selectedDayId}|${destinationName ?? ""}|${stops
                    .map((s) => `${s.key}:${s.coords.lat.toFixed(5)},${s.coords.lng.toFixed(5)}`)
                    .join(";")}`,
                [selectedDayId, destinationName, stops],
              );

              const fitView = useMemo(
                () => computeFitView(stops, viewportSize.width, viewportSize.height),
                [stops, viewportSize.width, viewportSize.height],
              );

              const view: MapView =
                viewOverride && viewOverride.scopeKey === scopeKey
                  ? { center: viewOverride.center, zoom: viewOverride.zoom }
                  : fitView;

              const legs = useMemo<MappedLeg[]>(() => {
                const out: MappedLeg[] = [];
                for (const day of visibleDays) {
                  const dayStops = stops.filter((s) => s.dayId === day.id);
                  for (let i = 0; i < dayStops.length - 1; i++) {
                    const from = dayStops[i];
                    const to = dayStops[i + 1];
                    const estimate = estimateRoadLeg(from.coords, to.coords);
                    const directionsUrl =
                      googleMapsDirectionsUrl([from.coords, to.coords]) ??
                      googleMapsPlaceUrl({ lat: to.coords.lat, lng: to.coords.lng, name: to.placeName });
                    out.push({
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
                return out;
              }, [visibleDays, stops]);

              const totalRoadKm = legs.reduce((sum, l) => sum + l.estimate.roadKm, 0);
              const totalMinutes = legs.reduce((sum, l) => sum + l.estimate.durationMinutes, 0);

              useEffect(() => {
                const missingKeys = [
                  ...new Set(
                    legs
                      .filter((leg) => leg.estimate.roadKm > 0)
                      .map((leg) => legCacheKey(leg.from.coords, leg.to.coords))
                      .filter((key) => !roadRouteCache.has(key)),
                  ),
                ];
                if (!missingKeys.length) return;

                const controller = new AbortController();
                Promise.allSettled(
                  missingKeys.map(async (key) => {
                    const res = await fetch(
                      `https://router.project-osrm.org/route/v1/driving/${key}?overview=simplified&geometries=geojson`,
                      { signal: controller.signal },
                    );
                    if (!res.ok) return null;
                    const data = (await res.json()) as {
                      routes?: { geometry?: { coordinates?: [number, number][] } }[];
                    };
                    const raw = data.routes?.[0]?.geometry?.coordinates;
                    if (!Array.isArray(raw) || raw.length < 2) return null;
                    const coords: Coordinates[] = raw.map(([lng, lat]) => ({ lat, lng }));
                    roadRouteCache.set(key, coords);
                    return [key, coords] as const;
                  }),
                ).then((results) => {
                  if (controller.signal.aborted) return;
                  const updates: Record<string, Coordinates[]> = {};
                  for (const r of results) {
                    if (r.status === "fulfilled" && r.value) {
                      updates[r.value[0]] = r.value[1];
                    }
                  }
                  if (Object.keys(updates).length) {
                    setRoadRoutes((prev) => ({ ...prev, ...updates }));
                  }
                });

                return () => controller.abort();
              }, [legs]);

              const activeStop = stops.find((s) => s.key === selectedStopKey) ?? stops[0] ?? null;
              const activeNextLeg = activeStop
                ? legs.find((l) => l.from.key === activeStop.key)
                : undefined;
              const fullRouteDirectionsUrl = googleMapsDirectionsUrl(stops.map((s) => s.coords));

              const centerWorldX = lngToWorldX(view.center.lng, view.zoom);
              const centerWorldY = latToWorldY(view.center.lat, view.zoom);
              const topLeftWorldX = centerWorldX - viewportSize.width / 2;
              const topLeftWorldY = centerWorldY - viewportSize.height / 2;

              const projectedStops = useMemo(() => {
                const { projected: projectedStops, occupiedBoxes, dotBoxes } = useMemo(() => {
                  const raw = stops.map((stop) => ({
                    stop,
                    px: lngToWorldX(stop.coords.lng, view.zoom) - topLeftWorldX,
                    py: latToWorldY(stop.coords.lat, view.zoom) - topLeftWorldY,
                  }));
                  return assignPinPlacements(
                    raw,
                    activeStop?.key ?? null,
                    viewportSize.width,
                    viewportSize.height,
                  );
                }, [stops, view.zoom, topLeftWorldX, topLeftWorldY, activeStop?.key, viewportSize.width, viewportSize.height]);

                const stopPixelMap = useMemo(() => {
                  const map = new Map<string, ProjectedStop>();
                  for (const p of projectedStops) map.set(p.stop.key, p);
                  return map;
                }, [projectedStops]);

                const visibleLegBadges = useMemo(() => {
                  const placedLegBoxes: Box[] = [];
                  const out: { id: string; x: number; y: number; text: string }[] = [];
                  for (const leg of legs) {
                    if (leg.estimate.roadKm <= 0) continue;
                    const p1 = stopPixelMap.get(leg.from.key);
                    const p2 = stopPixelMap.get(leg.to.key);
                    if (!p1 || !p2) continue;
                    const distPx = Math.hypot(p2.px - p1.px, p2.py - p1.py);
                    if (distPx < 88) continue;

                    const key = legCacheKey(leg.from.coords, leg.to.coords);
                    const roadCoords = roadRoutes[key] ?? roadRouteCache.get(key);
                    let midX = (p1.px + p2.px) / 2;
                    let midY = (p1.py + p2.py) / 2;
                    if (roadCoords && roadCoords.length >= 2) {
                      const midCoord = roadCoords[Math.floor(roadCoords.length / 2)];
                      midX = lngToWorldX(midCoord.lng, view.zoom) - topLeftWorldX;
                      midY = latToWorldY(midCoord.lat, view.zoom) - topLeftWorldY;
                    }

                    const box: Box = [midX - 44, midY - 12, midX + 44, midY + 12];
                    if (
                      box[0] < 8 ||
                      box[2] > viewportSize.width - 8 ||
                      box[1] < 8 ||
                      box[3] > viewportSize.height - 8
                    ) {
                      continue;
                    }
                    const collides =
                      occupiedBoxes.some((b) => overlapArea(box, b) >= 40) ||
                      dotBoxes.some((b) => overlapArea(box, b) >= 40) ||
                      placedLegBoxes.some((b) => overlapArea(box, b) >= 40);
                    if (collides) continue;

                    placedLegBoxes.push(box);
                    out.push({
                      id: leg.id,
                      x: midX,
                      y: midY,
                      text: `~${formatDistanceKm(leg.estimate.roadKm)} · ${formatShortDuration(leg.estimate.durationMinutes)}`,
                    });
                  }
                  return out;
                }, [
                  legs,
                  stopPixelMap,
                  roadRoutes,
                  view.zoom,
                  topLeftWorldX,
                  topLeftWorldY,
                  viewportSize.width,
                  viewportSize.height,
                  occupiedBoxes,
                  dotBoxes,
                ]);

                const tiles = useMemo(() => {
                  const maxTile = 2 ** view.zoom;
                  const minTx = Math.floor(topLeftWorldX / TILE_SIZE);
                  const maxTx = Math.floor((topLeftWorldX + viewportSize.width) / TILE_SIZE);
                  const minTy = Math.max(0, Math.floor(topLeftWorldY / TILE_SIZE));
                  const maxTy = Math.min(maxTile - 1, Math.floor((topLeftWorldY + viewportSize.height) / TILE_SIZE));

                  const list: { key: string; left: number; top: number; url: string; fallbackUrl: string }[] = [];
                  for (let tx = minTx; tx <= maxTx; tx++) {
                    const wrappedTx = ((tx % maxTile) + maxTile) % maxTile;
                    for (let ty = minTy; ty <= maxTy; ty++) {
                      const sub = ["a", "b", "c", "d"][Math.abs(wrappedTx + ty) % 4];
                      list.push({
                        key: `${view.zoom}:${tx}:${ty}`,
                        left: tx * TILE_SIZE - topLeftWorldX,
                        top: ty * TILE_SIZE - topLeftWorldY,
                        url: `https://${sub}.basemaps.cartocdn.com/rastertiles/voyager/${view.zoom}/${wrappedTx}/${ty}@2x.png`,
                        url: `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${view.zoom}/${ty}/${wrappedTx}`,
                        fallbackUrl: `https://tile.openstreetmap.org/${view.zoom}/${wrappedTx}/${ty}.png`,
                      });
                    }
                  }
                  return list;
                }, [view.zoom, topLeftWorldX, topLeftWorldY, viewportSize.width, viewportSize.height]);

                const scaleBar = useMemo(
                  () => computeScaleBar(view.center.lat, view.zoom),
                  [view.center.lat, view.zoom],
                );

                function handleZoom(delta: number) {
                  const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, view.zoom + delta));
                  if (nextZoom === view.zoom) return;
                  setViewOverride({
                    scopeKey,
                    center: view.center,
                    zoom: nextZoom,
                  });
                }

                function handlePointerDown(e: PointerEvent<HTMLDivElement>) {
                  if (e.button !== 0) return;
                  const target = e.target as HTMLElement | null;
                  if (target?.closest("button, a")) return;
                  e.currentTarget.setPointerCapture(e.pointerId);
                  dragRef.current = {
                    pointerId: e.pointerId,
                    startX: e.clientX,
                    startY: e.clientY,
                    startCenterWorldX: centerWorldX,
                    startCenterWorldY: centerWorldY,
                    zoom: view.zoom,
                  };
                  setIsDragging(true);
                }

                function handlePointerMove(e: PointerEvent<HTMLDivElement>) {
                  const drag = dragRef.current;
                  if (!drag || drag.pointerId !== e.pointerId) return;
                  const dx = e.clientX - drag.startX;
                  const dy = e.clientY - drag.startY;
                  const nextCenterWorldX = drag.startCenterWorldX - dx;
                  const maxWorld = TILE_SIZE * 2 ** drag.zoom;
                  const nextCenterWorldY = Math.min(
                    maxWorld - 60,
                    Math.max(60, drag.startCenterWorldY - dy),
                  );
                  setViewOverride({
                    scopeKey,
                    center: {
                      lat: worldYToLat(nextCenterWorldY, drag.zoom),
                      lng: worldXToLng(nextCenterWorldX, drag.zoom),
                    },
                    zoom: drag.zoom,
                  });
                }

                function handlePointerUp(e: PointerEvent<HTMLDivElement>) {
                  if (dragRef.current?.pointerId === e.pointerId) {
                    dragRef.current = null;
                    setIsDragging(false);
                  }
                }

                const activeSubtitle = activeStop ? summarizeStopSubtitle(activeStop) : null;

                return (
                  <section className="trip-map-section" aria-labelledby="trip-map-heading">
                    <div className="trip-map-header">
                      <h2 id="trip-map-heading">Bản đồ &amp; Lộ trình di chuyển</h2>
                      <p className="booking-meta">
                        Hiển thị vị trí các địa điểm trong lịch trình, ước tính khoảng cách và thời gian di chuyển giữa các điểm dừng.
                      </p>
                    </div>

                    {/* Day filter pills + full route button */}
                    {days.length > 0 && (
                      <div className="trip-map-toolbar">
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

                        {fullRouteDirectionsUrl && (
                          <a
                            className="trip-map-route-cta"
                            href={fullRouteDirectionsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <Icon name="itinerary" size={16} /> Chỉ đường toàn tuyến
                            <Icon name="external" size={16} />
                          </a>
                        )}
                      </div>
                    )}

                    {/* Compact inline KPI strip */}
                    <div className="trip-map-kpi-bar">
                      <span className="trip-map-kpi-item">
                        <Icon name="date" size={16} />
                        {stops.length}/{allItemsCount} hoạt động
                      </span>
                      <span className="trip-map-kpi-sep" aria-hidden="true">·</span>
                      <span className="trip-map-kpi-item">
                        <Icon name="itinerary" size={16} />
                        {legs.length} chặng di chuyển
                      </span>
                      <span className="trip-map-kpi-sep" aria-hidden="true">·</span>
                      <span className="trip-map-kpi-item">
                        <Icon name="place" size={16} />
                        {legs.length ? `~${formatDistanceKm(totalRoadKm)}` : "0 km"}
                      </span>
                      <span className="trip-map-kpi-sep" aria-hidden="true">·</span>
                      <span className="trip-map-kpi-item">
                        <Icon name="time" size={16} />
                        {legs.length ? `~${formatTravelDuration(totalMinutes)}` : "0 phút"}
                      </span>
                    </div>

                    {!stops.length ? (
                      <div className="trip-map-empty">
                        <p className="booking-meta">
                          Chưa có hoạt động nào gắn địa điểm có tọa độ GPS trong phạm vi đang chọn. Khi thêm hoặc sửa hoạt động, hãy chọn địa điểm từ danh mục TripMate để hiển thị vị trí và tính khoảng cách di chuyển.
                        </p>
                      </div>
                    ) : (
                      <>
                        <div className="trip-map-workspace">
                          {/* Left active stop detail card */}
                          {activeStop && (
                            <article className="trip-map-detail-card" aria-live="polite">
                              <div className="trip-map-stop-eyebrow">
                                Điểm dừng · Ngày {activeStop.dayNumber} (
                                {formatTripDate(activeStop.dayDate)}) ·{" "}
                                {placeKinds[activeStop.placeKind] ?? activeStop.placeKind}
                              </div>

                              <div className="trip-map-detail-head">
                                <div className="trip-map-detail-title-col">
                                  <span
                                    className={`trip-map-kind-badge kind-${activeStop.placeKind.toLowerCase()}`}
                                  >
                                    {kindUpperLabel(activeStop.placeKind)}
                                  </span>
                                  <h3>{activeStop.placeName}</h3>
                                  {activeSubtitle && (
                                    <p className="trip-map-detail-subtitle">{activeSubtitle}</p>
                                  )}
                                </div>

                                <div className="trip-map-thumb">
                                  {activeStop.imageUrl && !failedImages[activeStop.key] ? (
                                    // eslint-disable-next-line @next/next/no-img-element
                                    <img
                                      src={activeStop.imageUrl}
                                      alt={activeStop.placeName}
                                      referrerPolicy="no-referrer"
                                      onError={() =>
                                        setFailedImages((prev) => ({
                                          ...prev,
                                          [activeStop.key]: true,
                                        }))
                                      }
                                    />
                                  ) : (
                                    <Icon
                                      name={
                                        activeStop.placeKind === "HOTEL"
                                          ? "hotel"
                                          : activeStop.placeKind === "RESTAURANT"
                                            ? "restaurant"
                                            : "explore"
                                      }
                                      size={24}
                                    />
                                  )}
                                </div>
                              </div>

                              <div className="trip-map-info-list">
                                <div className="trip-map-info-row">
                                  <Icon name="place" size={16} />
                                  <div>
                                    <strong>Địa chỉ:</strong>
                                    <span>{activeStop.address ?? "Đang cập nhật"}</span>
                                  </div>
                                </div>
                                <div className="trip-map-info-row">
                                  <Icon name="time" size={16} />
                                  <div>
                                    <strong>Khung giờ:</strong>
                                    <span>
                                      {activeStop.timeRange
                                        ? `${activeStop.timeRange}${activeStop.durationMinutes
                                          ? ` (Thời gian: ~${formatTravelDuration(activeStop.durationMinutes)})`
                                          : ""
                                        }`
                                        : "Linh hoạt trong ngày"}
                                    </span>
                                  </div>
                                </div>
                                <div className="trip-map-info-row">
                                  <Icon name="globe" size={16} />
                                  <div>
                                    <strong>Tọa độ GPS:</strong>
                                    <span>
                                      {activeStop.coords.lat.toFixed(5)},{" "}
                                      {activeStop.coords.lng.toFixed(5)}
                                    </span>
                                  </div>
                                </div>
                              </div>

                              {activeNextLeg && (
                                <div className="trip-map-next-callout">
                                  <div className="trip-map-next-top">
                                    <Icon name="itinerary" size={16} />
                                    <button
                                      type="button"
                                      className="trip-map-next-jump"
                                      onClick={() => setSelectedStopKey(activeNextLeg.to.key)}
                                    >
                                      Chặng tiếp theo: Đến{" "}
                                      <strong>{activeNextLeg.to.placeName}</strong>{" "}
                                      <span>
                                        (~{formatDistanceKm(activeNextLeg.estimate.roadKm)} · ~
                                        {formatTravelDuration(activeNextLeg.estimate.durationMinutes)})
                                      </span>
                                    </button>
                                  </div>
                                  <a
                                    className="trip-map-next-dir"
                                    href={activeNextLeg.directionsUrl}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                  >
                                    Chỉ đường chặng này <Icon name="external" size={16} />
                                  </a>
                                </div>
                              )}

                              <div className="trip-map-detail-actions">
                                <a
                                  className="trip-map-btn-navy"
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
                                <Link
                                  className="trip-map-btn-outline"
                                  href={servicePath(activeStop.placeKind, activeStop.placeId)}
                                >
                                  Xem dịch vụ
                                </Link>
                              </div>
                            </article>
                          )}

                          {/* Right interactive tile map board */}
                          <div className="trip-map-board">
                            <div className="trip-map-board-bar">
                              <span className="trip-map-board-title">
                                <Icon name="explore" size={16} /> Sơ đồ tọa độ điểm dừng ({stops.length} vị trí)
                              </span>
                              <div className="trip-map-legend">
                                <span className="trip-map-legend-item kind-hotel">Khách sạn</span>
                                <span className="trip-map-legend-item kind-restaurant">Nhà hàng</span>
                                <span className="trip-map-legend-item kind-attraction">Điểm tham quan</span>
                              </div>
                            </div>

                            <div
                              ref={viewportRef}
                              className={`trip-map-viewport${isDragging ? " is-dragging" : ""}`}
                              role="region"
                              aria-label="Sơ đồ bản đồ và lộ trình các điểm dừng"
                              onPointerDown={handlePointerDown}
                              onPointerMove={handlePointerMove}
                              onPointerUp={handlePointerUp}
                              onPointerCancel={handlePointerUp}
                            >
                              {/* Map tiles layer */}
                              <div className="trip-map-tiles-layer" aria-hidden="true">
                                {tiles.map((tile) => (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    key={tile.key}
                                    src={tile.url}
                                    alt=""
                                    className="trip-map-tile"
                                    draggable={false}
                                    referrerPolicy="no-referrer"
                                    style={{ left: tile.left, top: tile.top }}
                                    onError={(e) => {
                                      const img = e.currentTarget;
                                      if (img.dataset.fallbackApplied) return;
                                      img.dataset.fallbackApplied = "1";
                                      img.src = tile.fallbackUrl;
                                    }}
                                  />
                                ))}
                              </div>

                              {/* Route polylines layer */}
                              <svg
                                className="trip-map-svg-layer"
                                viewBox={`0 0 ${viewportSize.width} ${viewportSize.height}`}
                                aria-hidden="true"
                              >
                                {legs.map((leg) => {
                                  const p1 = stopPixelMap.get(leg.from.key);
                                  const p2 = stopPixelMap.get(leg.to.key);
                                  if (!p1 || !p2) return null;
                                  const rKey = legCacheKey(leg.from.coords, leg.to.coords);
                                  const roadCoords = roadRoutes[rKey] ?? roadRouteCache.get(rKey);
                                  if (roadCoords && roadCoords.length >= 2) {
                                    const polyPoints = roadCoords
                                      .map(
                                        (c) =>
                                          `${(lngToWorldX(c.lng, view.zoom) - topLeftWorldX).toFixed(1)},${(latToWorldY(c.lat, view.zoom) - topLeftWorldY).toFixed(1)}`,
                                      )
                                      .join(" ");
                                    return (
                                      <g key={leg.id}>
                                        <polyline
                                          points={polyPoints}
                                          fill="none"
                                          stroke="#ffffff"
                                          strokeWidth={6}
                                          strokeLinejoin="round"
                                          strokeLinecap="round"
                                          opacity={0.92}
                                        />
                                        <polyline
                                          points={polyPoints}
                                          fill="none"
                                          stroke="#2563eb"
                                          strokeWidth={3.5}
                                          strokeLinejoin="round"
                                          strokeLinecap="round"
                                        />
                                      </g>
                                    );
                                  }
                                  return (
                                    <g key={leg.id}>
                                      <line
                                        x1={p1.px}
                                        y1={p1.py}
                                        x2={p2.px}
                                        y2={p2.py}
                                        stroke="#ffffff"
                                        strokeWidth={6}
                                        strokeLinecap="round"
                                        opacity={0.92}
                                      />
                                      <line
                                        x1={p1.px}
                                        y1={p1.py}
                                        x2={p2.px}
                                        y2={p2.py}
                                        stroke="#2563eb"
                                        strokeWidth={3.5}
                                        strokeLinecap="round"
                                      />
                                    </g>
                                  );
                                })}
                              </svg>

                              {/* Overlay: leg badges & interactive stop markers */}
                              <div className="trip-map-overlay-layer">
                                {legs.map((leg) => {
                                  const p1 = stopPixelMap.get(leg.from.key);
                                  const p2 = stopPixelMap.get(leg.to.key);
                                  if (!p1 || !p2 || leg.estimate.roadKm <= 0) return null;
                                  const distPx = Math.hypot(p2.px - p1.px, p2.py - p1.py);
                                  if (distPx < 58) return null;
                                  const midX = (p1.px + p2.px) / 2;
                                  const midY = (p1.py + p2.py) / 2;
                                  return (
                                    <span
                                      key={leg.id}
                                      className="trip-map-leg-pill"
                                      style={{ left: midX, top: midY }}
                                    >
                                      ~{formatDistanceKm(leg.estimate.roadKm)} ·{" "}
                                      {formatShortDuration(leg.estimate.durationMinutes)}
                                    </span>
                                  );
                                })}
                                {visibleLegBadges.map((badge) => (
                                  <span
                                    key={badge.id}
                                    className="trip-map-leg-pill"
                                    style={{ left: badge.x, top: badge.y }}
                                  >
                                    {badge.text}
                                  </span>
                                ))}

                                {projectedStops.map(({ stop, px, py, placement }) => {
                                  {
                                    projectedStops.map(({ stop, px, py, placement, compact }) => {
                                      const isSelected = activeStop?.key === stop.key;
                                      return (
                                        <button
                                          key={stop.key}
                                          type="button"
                                          title={stop.placeName}
                                          className={`trip-map-marker kind-${stop.placeKind.toLowerCase()}${isSelected ? " is-selected" : ""
                                            }`}
                                          style={{ left: px, top: py }}
                                          aria-label={`Điểm dừng ${stop.label}: ${stop.placeName}`}
                                          aria-pressed={isSelected}
                                          onClick={() => setSelectedStopKey(stop.key)}
                                        >
                                          <span className="trip-map-dot" aria-hidden="true" />
                                          <span className={`trip-map-callout pos-${placement}`}>
                                            <span
                                              className={`trip-map-callout pos-${placement}${compact && !isSelected ? " is-compact" : ""
                                                }`}
                                            >
                                              {isSelected && (
                                                <span className="trip-map-callout-pin" aria-hidden="true">
                                                  <Icon name="place" size={16} />
                                                </span>
                                              )}
                                              <span className="trip-map-callout-body">
                                                <span className="trip-map-callout-top">
                                                  <span className="trip-map-callout-code">#{stop.label}</span>
                                                  <span className="trip-map-callout-name">{stop.placeName}</span>
                                                </span>
                                                {isSelected && stop.address && (
                                                  <span className="trip-map-callout-addr">{stop.address}</span>
                                                )}
                                              </span>
                                            </span>
                                        </button>
                                      );
                                    })
                                  }
                </div>

                              {/* Zoom & fit controls */}
                              <div className="trip-map-controls" role="group" aria-label="Điều khiển bản đồ">
                                <button
                                  type="button"
                                  className="trip-map-ctrl-btn"
                                  title="Phóng to"
                                  aria-label="Phóng to bản đồ"
                                  disabled={view.zoom >= MAX_ZOOM}
                                  onClick={() => handleZoom(1)}
                                >
                                  +
                                </button>
                                <button
                                  type="button"
                                  className="trip-map-ctrl-btn"
                                  title="Thu nhỏ"
                                  aria-label="Thu nhỏ bản đồ"
                                  disabled={view.zoom <= MIN_ZOOM}
                                  onClick={() => handleZoom(-1)}
                                >
                                  −
                                </button>
                                <button
                                  type="button"
                                  className="trip-map-ctrl-btn"
                                  title="Căn vừa toàn tuyến"
                                  aria-label="Căn vừa toàn tuyến"
                                  onClick={() => setViewOverride(null)}
                                >
                                  <Icon name="explore" size={16} />
                                </button>
                              </div>

                              {/* Scale bar */}
                              <div className="trip-map-scale-bar" aria-hidden="true">
                                <div>{scaleBar.label}</div>
                                <div className="trip-map-scale-line" style={{ width: scaleBar.widthPx }} />
                              </div>

                              <div className="trip-map-attribution" aria-hidden="true">
                                © OpenStreetMap · CARTO
                                © Esri · OpenStreetMap
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Detailed route legs table */}
                        {legs.length > 0 && (
                          <div className="trip-map-legs">
                            <h3>Chi tiết các chặng di chuyển ({legs.length} chặng)</h3>
                            <ol className="trip-map-legs-list">
                              {legs.map((leg, idx) => (
                                <li key={leg.id} className="trip-map-leg-row">
                                  <div className="trip-map-leg-main">
                                    <span className="trip-map-leg-badge">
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
