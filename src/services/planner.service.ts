import { prisma } from "@/lib/prisma";
import { Prisma } from "@/generated/prisma/client";
import { requireFound, conflict } from "@/lib/api/errors";
import {
  datesBetween,
  dateString,
  futureDate,
} from "@/lib/validations/business";
import {
  type Suggestion,
  type SuggestionInput,
  type SuggestionItem,
  type SuggestionPlaceMeta,
} from "@/lib/validations/planner";

export function plannerDestinations() {
  return prisma.destinations.findMany({
    where: { places: { some: {} } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: 100,
  });
}

const interestKeywords: Record<string, string[]> = {
  "Ẩm thực": ["ẩm thực", "food", "ăn", "quán", "nhà hàng", "đặc sản", "cafe", "cà phê", "hải sản"],
  Biển: ["biển", "beach", "island", "đảo", "vịnh", "bay", "du thuyền", "tắm biển"],
  "Thiên nhiên": [
    "nature",
    "natural",
    "thiên nhiên",
    "park",
    "núi",
    "waterfall",
    "thác",
    "hang",
    "động",
    "rừng",
    "hồ",
  ],
  "Văn hóa": ["culture", "cultural", "museum", "văn hóa", "bảo tàng", "làng nghề", "chùa", "đền"],
  "Lịch sử": ["historic", "history", "di tích", "lịch sử", "heritage", "cố đô", "hoàng thành", "lăng"],
  "Nghỉ dưỡng": ["resort", "spa", "nghỉ dưỡng", "thư giãn", "khách sạn", "villa"],
};

type CandidatePlace = {
  id: number;
  name: string;
  kind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  address_full: string | null;
  description: string | null;
  latitude: Prisma.Decimal | null;
  longitude: Prisma.Decimal | null;
  place_images: { url: string }[];
  attraction_details: {
    ticket_types: { name: string; price: Prisma.Decimal }[];
    attraction_categories: { name: string; code: string };
  } | null;
  restaurant_details: {
    cuisine_text: string | null;
    average_cost_per_person: Prisma.Decimal | null;
    currency: string | null;
  } | null;
  hotel_details: {
    star_rating: number | null;
  } | null;
};

function haversineKm(
  aLat: number,
  aLng: number,
  bLat: number,
  bLng: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const sinLat = Math.sin(dLat / 2);
  const sinLng = Math.sin(dLng / 2);
  const h =
    sinLat * sinLat +
    Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * sinLng * sinLng;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

function extractPromptInterests(text: string, existing: string[]): string[] {
  const lower = text.toLowerCase();
  const merged = new Set(existing);
  for (const [interest, words] of Object.entries(interestKeywords)) {
    if (words.some((w) => lower.includes(w))) merged.add(interest);
  }
  return [...merged];
}

function estimatePlaceCost(
  place: CandidatePlace,
  partySize: number,
): { cost: string | null; sourceNote: string } {
  if (place.kind === "ATTRACTION") {
    const ticket = place.attraction_details?.ticket_types[0];
    if (ticket) {
      const est = ticket.price.mul(partySize);
      if (est.lte("999999999999.99")) {
        return {
          cost: est.toFixed(2),
          sourceNote: `Dự toán từ giá vé "${ticket.name}" cho ${partySize} khách; chưa kiểm tra tồn vé theo ngày.`,
        };
      }
    }
  }
  if (
    place.kind === "RESTAURANT" &&
    place.restaurant_details?.average_cost_per_person != null &&
    place.restaurant_details.currency === "VND"
  ) {
    const est = place.restaurant_details.average_cost_per_person.mul(partySize);
    if (est.lte("999999999999.99")) {
      return {
        cost: est.toFixed(2),
        sourceNote: `Dự toán theo chi phí trung bình/người cho ${partySize} khách; thực tế tùy món gọi.`,
      };
    }
  }
  return {
    cost: null,
    sourceNote:
      place.kind === "HOTEL"
        ? "Gợi ý nơi nghỉ; chưa chọn hạng phòng hay kiểm tra giá theo đêm."
        : "Chưa có giá niêm yết cho lựa chọn cụ thể; bạn có thể tự nhập dự toán.",
  };
}

function categoryLabelOf(place: CandidatePlace): string | null {
  if (place.kind === "ATTRACTION") {
    return place.attraction_details?.attraction_categories.name ?? "Điểm tham quan";
  }
  if (place.kind === "RESTAURANT") {
    return place.restaurant_details?.cuisine_text ?? "Nhà hàng địa phương";
  }
  const stars = place.hotel_details?.star_rating;
  return stars ? `Khách sạn ${stars} sao` : "Lưu trú";
}

function orderStopsByCoordinates(places: CandidatePlace[]): CandidatePlace[] {
  if (places.length <= 2) return places;
  const remaining = [...places];
  const ordered: CandidatePlace[] = [remaining.shift()!];
  while (remaining.length) {
    const last = ordered[ordered.length - 1];
    if (last.latitude == null || last.longitude == null) {
      ordered.push(remaining.shift()!);
      continue;
    }
    const lastLat = Number(last.latitude);
    const lastLng = Number(last.longitude);
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const cand = remaining[i];
      if (cand.latitude == null || cand.longitude == null) continue;
      const dist = haversineKm(
        lastLat,
        lastLng,
        Number(cand.latitude),
        Number(cand.longitude),
      );
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    ordered.push(...remaining.splice(bestIdx, 1));
  }
  return ordered;
}

type GeminiDayOutput = {
  date?: unknown;
  items?: unknown;
};

type GeminiResponseJson = {
  aiSummary?: unknown;
  days?: unknown;
};

async function generateWithGemini(
  apiKey: string,
  destination: { id: number; name: string },
  dates: Date[],
  input: SuggestionInput,
  effectiveInterests: string[],
  candidates: {
    hotels: CandidatePlace[];
    restaurants: CandidatePlace[];
    attractions: CandidatePlace[];
  },
  placeById: Map<number, CandidatePlace>,
): Promise<{
  aiSummary: string;
  days: { date: string; items: { placeId: number; title: string; startTime: string; endTime: string; note: string }[] }[];
} | null> {
  const dateStrings = dates.map((d) => dateString(d));
  const partySize = input.adults + input.children;
  const compactPool = [
    ...candidates.attractions.slice(0, 24),
    ...candidates.restaurants.slice(0, 14),
    ...candidates.hotels.slice(0, 8),
  ].map((p) => ({
    id: p.id,
    name: p.name,
    kind: p.kind,
    category: categoryLabelOf(p),
    lat: p.latitude ? Number(p.latitude).toFixed(4) : null,
    lng: p.longitude ? Number(p.longitude).toFixed(4) : null,
    estCostVnd: estimatePlaceCost(p, partySize).cost,
  }));

  const systemPrompt = [
    "Bạn là TripMate AI — chuyên gia lập lịch trình du lịch Việt Nam.",
    "Chỉ được sử dụng placeId có trong danh sách địa điểm được cung cấp. KHÔNG được bịa placeId hoặc tên địa điểm ngoài danh sách.",
    "Mỗi placeId chỉ được xuất hiện TỐI ĐA 1 lần trên toàn bộ chuyến đi.",
    "Mỗi ngày có tối đa 5 hoạt động, sắp xếp hợp lý theo giờ (HH:mm) với endTime > startTime, xen kẽ tham quan, ăn uống (buổi trưa/tối) và nhận phòng khách sạn vào ngày đầu nếu đi từ 2 ngày trở lên.",
    "Nếu có tọa độ lat/lng, ưu tiên gom các điểm gần nhau trong cùng ngày để tối ưu quãng đường.",
    "Trả về JSON thuần đúng cấu trúc: { \"aiSummary\": string, \"days\": [{ \"date\": \"YYYY-MM-DD\", \"items\": [{ \"placeId\": number, \"title\": string, \"startTime\": \"HH:mm\", \"endTime\": \"HH:mm\", \"note\": string }] }] }.",
  ].join(" ");

  const userPrompt = JSON.stringify({
    destination: destination.name,
    dates: dateStrings,
    style: input.style,
    group: input.group,
    adults: input.adults,
    children: input.children,
    budgetVnd: input.budget,
    interests: effectiveInterests,
    specialRequirements: input.requirements,
    naturalDescription: input.description,
    places: compactPool,
  });

  const model = process.env.GEMINI_MODEL?.trim() || "gemini-2.5-flash";
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`;

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(12000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: userPrompt }] }],
        generationConfig: {
          temperature: 0.4,
          responseMimeType: "application/json",
        },
      }),
    });
    if (!res.ok) return null;
    const payload = (await res.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[];
    };
    const rawText = payload.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) return null;

    const parsed = JSON.parse(rawText) as GeminiResponseJson;
    if (!Array.isArray(parsed.days)) return null;

    const usedIds = new Set<number>();
    const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;
    const byDate = new Map<string, GeminiDayOutput>();
    for (const day of parsed.days as GeminiDayOutput[]) {
      if (typeof day?.date === "string") byDate.set(day.date, day);
    }

    const validatedDays = dateStrings.map((dStr, idx) => {
      const rawDay = byDate.get(dStr) ?? (parsed.days as GeminiDayOutput[])[idx];
      const rawItems = Array.isArray(rawDay?.items) ? rawDay.items : [];
      const validItems: {
        placeId: number;
        title: string;
        startTime: string;
        endTime: string;
        note: string;
      }[] = [];

      for (const item of rawItems) {
        if (validItems.length >= 5) break;
        const pid = Number((item as Record<string, unknown>)?.placeId);
        if (!Number.isInteger(pid) || usedIds.has(pid)) continue;
        const place = placeById.get(pid);
        if (!place) continue;

        const startTime = String((item as Record<string, unknown>)?.startTime ?? "");
        const endTime = String((item as Record<string, unknown>)?.endTime ?? "");
        if (!timeRegex.test(startTime) || !timeRegex.test(endTime) || endTime <= startTime) {
          continue;
        }
        usedIds.add(pid);
        const rawTitle = String((item as Record<string, unknown>)?.title ?? "").trim();
        const rawNote = String((item as Record<string, unknown>)?.note ?? "").trim();
        validItems.push({
          placeId: pid,
          title: (rawTitle || place.name).slice(0, 150),
          startTime,
          endTime,
          note: (rawNote || `Gợi ý bởi Gemini AI cho ${destination.name}.`).slice(0, 1200),
        });
      }
      validItems.sort((a, b) => a.startTime.localeCompare(b.startTime));
      return { date: dStr, items: validItems };
    });

    const totalItems = validatedDays.reduce((s, d) => s + d.items.length, 0);
    if (totalItems === 0) return null;

    const aiSummary =
      typeof parsed.aiSummary === "string" && parsed.aiSummary.trim()
        ? parsed.aiSummary.trim().slice(0, 400)
        : `Gemini AI đã thiết kế lịch trình ${dateStrings.length} ngày tại ${destination.name} dựa trên ${totalItems} địa điểm thực tế.`;

    return { aiSummary, days: validatedDays };
  } catch {
    return null;
  }
}

export async function suggestTrip(input: SuggestionInput): Promise<Suggestion> {
  futureDate(input.startDate);
  const dates = datesBetween(input.startDate, input.endDate, true, 14);
  const destination = requireFound(
    await prisma.destinations.findUnique({
      where: { id: input.destinationId },
      select: { id: true, name: true },
    }),
  );

  // Bound each category independently so hotels cannot crowd out attractions.
  const groups = (await Promise.all(
    ["HOTEL", "RESTAURANT", "ATTRACTION"].map((kind) =>
      prisma.places.findMany({
        where: { destination_id: destination.id, kind },
        take: 40,
        orderBy: { id: "asc" },
        select: {
          id: true,
          name: true,
          kind: true,
          address_full: true,
          description: true,
          latitude: true,
          longitude: true,
          place_images: {
            orderBy: [{ is_default: "desc" }, { sort_order: "asc" }],
            take: 1,
            select: { url: true },
          },
          attraction_details: {
            select: {
              ticket_types: {
                where: { status: "ACTIVE", currency: "VND", price: { gte: 0 } },
                orderBy: { price: "asc" },
                take: 1,
                select: { name: true, price: true },
              },
              attraction_categories: { select: { name: true, code: true } },
            },
          },
          restaurant_details: {
            select: {
              cuisine_text: true,
              average_cost_per_person: true,
              currency: true,
            },
          },
          hotel_details: {
            select: {
              star_rating: true,
            },
          },
        },
      }),
    ),
  )) as [CandidatePlace[], CandidatePlace[], CandidatePlace[]];

  const [hotels, restaurants, attractions] = groups;
  if (!groups.some((g) => g.length)) {
    conflict("Điểm đến chưa có địa điểm để gợi ý.");
  }

  const placeById = new Map<number, CandidatePlace>();
  for (const p of [...hotels, ...restaurants, ...attractions]) {
    placeById.set(p.id, p);
  }

  const promptText = `${input.description} ${input.requirements}`.trim();
  const effectiveInterests = extractPromptInterests(promptText, input.interests);
  const partySize = input.adults + input.children;

  const scorePlace = (p: CandidatePlace) => {
    const haystack = [
      p.name,
      p.description ?? "",
      p.attraction_details?.attraction_categories.name ?? "",
      p.attraction_details?.attraction_categories.code ?? "",
      p.restaurant_details?.cuisine_text ?? "",
    ]
      .join(" ")
      .toLowerCase();

    let s = effectiveInterests.reduce(
      (sum, interest) =>
        sum +
        Number((interestKeywords[interest] ?? []).some((k) => haystack.includes(k))),
      0,
    );
    if (promptText) {
      const tokens = promptText
        .toLowerCase()
        .split(/[\s,.;:!?/]+/)
        .filter((t) => t.length >= 3);
      for (const token of tokens.slice(0, 12)) {
        if (haystack.includes(token)) s += 1;
      }
    }
    return s;
  };

  const perActivityBudget = new Prisma.Decimal(input.budget).div(
    Math.max(1, dates.length * 2),
  );
  const withinBudget = (p: CandidatePlace) => {
    const ticket = p.attraction_details?.ticket_types[0];
    return ticket &&
      Number(input.budget) > 0 &&
      ticket.price.mul(partySize).lte(perActivityBudget)
      ? 1
      : 0;
  };

  attractions.sort(
    (a, b) =>
      scorePlace(b) - scorePlace(a) || withinBudget(b) - withinBudget(a) || a.id - b.id,
  );
  restaurants.sort((a, b) => scorePlace(b) - scorePlace(a) || a.id - b.id);
  hotels.sort(
    (a, b) =>
      (b.hotel_details?.star_rating ?? 0) - (a.hotel_details?.star_rating ?? 0) ||
      a.id - b.id,
  );

  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const geminiResult = geminiKey
    ? await generateWithGemini(
        geminiKey,
        destination,
        dates,
        input,
        effectiveInterests,
        { hotels, restaurants, attractions },
        placeById,
      )
    : null;

  let source: Suggestion["source"] = geminiResult ? "GEMINI" : "TRIPMATE_AI";
  let aiSummary = geminiResult?.aiSummary ?? "";
  let known = new Prisma.Decimal(0);
  let missing = 0;
  const days: Suggestion["days"] = [];
  const usedPlaceMeta: Record<number, SuggestionPlaceMeta> = {};

  const recordMeta = (place: CandidatePlace) => {
    usedPlaceMeta[place.id] = {
      kind: place.kind,
      category: categoryLabelOf(place),
      address: place.address_full,
      imageUrl: place.place_images[0]?.url ?? null,
      hasCoordinates: place.latitude != null && place.longitude != null,
    };
  };

  if (geminiResult) {
    for (const day of geminiResult.days) {
      const items: SuggestionItem[] = [];
      for (const raw of day.items) {
        const place = placeById.get(raw.placeId)!;
        recordMeta(place);
        const { cost, sourceNote } = estimatePlaceCost(place, partySize);
        if (cost == null) missing++;
        else known = known.plus(cost);
        items.push({
          placeId: place.id,
          title: raw.title,
          startTime: raw.startTime,
          endTime: raw.endTime,
          estimatedCost: cost,
          note: `${raw.note} (${sourceNote})`.slice(0, 1500),
        });
      }
      days.push({ date: day.date, items });
    }
  } else {
    source = "TRIPMATE_AI";
    let attractionIndex = 0;
    let restaurantIndex = 0;

    for (const [index, date] of dates.entries()) {
      const items: SuggestionItem[] = [];
      const dayAttractions: CandidatePlace[] = [];
      const count =
        input.style === "Thư giãn" ? 1 : input.style === "Năng động" ? 3 : 2;

      for (let i = 0; i < count && attractionIndex < attractions.length; i++) {
        dayAttractions.push(attractions[attractionIndex++]);
      }

      const orderedAttractions = orderStopsByCoordinates(dayAttractions);
      const slots: { place: CandidatePlace; start: string; end: string; reason: string }[] = [];

      const morningSlots = [
        ["09:00", "11:00"],
        ["14:00", "16:00"],
        ["16:15", "18:00"],
      ];
      orderedAttractions.forEach((place, i) => {
        const [start, end] = morningSlots[i] ?? ["16:15", "18:00"];
        const cat = categoryLabelOf(place);
        slots.push({
          place,
          start,
          end,
          reason: `Khám phá ${cat?.toLowerCase() ?? "điểm nổi bật"} phù hợp nhịp đi ${input.style.toLowerCase()}.`,
        });
      });

      if (restaurantIndex < restaurants.length) {
        const lunch = restaurants[restaurantIndex++];
        slots.push({
          place: lunch,
          start: "12:00",
          end: "13:15",
          reason: `Bữa trưa thưởng thức ${lunch.restaurant_details?.cuisine_text ?? "ẩm thực địa phương"}.`,
        });
      }

      if (index === 0 && hotels.length && dates.length > 1) {
        slots.push({
          place: hotels[0],
          start: "19:00",
          end: "20:00",
          reason: `Nhận phòng & nghỉ ngơi cho nhóm ${input.group.toLowerCase()} (${partySize} khách).`,
        });
      } else if (restaurantIndex < restaurants.length) {
        const dinner = restaurants[restaurantIndex++];
        slots.push({
          place: dinner,
          start: "19:00",
          end: "20:30",
          reason: `Bữa tối thư giãn cùng ${input.group.toLowerCase()}.`,
        });
      }

      for (const { place, start, end, reason } of slots) {
        recordMeta(place);
        const { cost, sourceNote } = estimatePlaceCost(place, partySize);
        if (cost == null) missing++;
        else known = known.plus(cost);
        items.push({
          placeId: place.id,
          title: place.name.slice(0, 150),
          startTime: start,
          endTime: end,
          estimatedCost: cost,
          note: `${reason} ${sourceNote}${place.latitude == null || place.longitude == null ? " Thiếu tọa độ." : ""}`.slice(
            0,
            1500,
          ),
        });
      }
      items.sort((a, b) => a.startTime.localeCompare(b.startTime));
      days.push({ date: dateString(date), items });
    }

    const totalPlaces = days.reduce((sum, d) => sum + d.items.length, 0);
    const interestSummary = effectiveInterests.length
      ? effectiveInterests.join(", ")
      : "trải nghiệm cân bằng";
    aiSummary = `TripMate AI đã tối ưu ${totalPlaces} điểm dừng trong ${dates.length} ngày tại ${destination.name} theo chủ đề ${interestSummary}, nhịp đi ${input.style.toLowerCase()} cho ${partySize} khách.`;
  }

  const warnings = [
    "Giờ hoạt động là khung giờ đề xuất; vui lòng kiểm tra giờ mở cửa thực tế trước khi xuất phát.",
    source === "GEMINI"
      ? "Lộ trình được Gemini AI sắp xếp từ 100% địa điểm có thật trong dữ liệu TripMate."
      : "Đang sử dụng TripMate AI Engine (phân tích từ khóa tiếng Việt + tối ưu thứ tự theo tọa độ); có thể bật Gemini AI bằng GEMINI_API_KEY.",
    "Chi phí tổng hợp từ giá vé/chi phí trung bình cấu hình sẵn; các mục thiếu giá được đánh dấu riêng.",
    "Lưu lịch trình không tự động giữ phòng, bàn hay mua vé; bạn có thể đặt dịch vụ riêng trong từng địa điểm.",
  ];

  if (days.some((d) => !d.items.length)) {
    warnings.push(
      "Chưa đủ địa điểm khác nhau cho mọi ngày; các ngày trống được giữ để bạn bổ sung.",
    );
  }

  return {
    source,
    aiSummary,
    destination,
    days,
    warnings,
    totalKnownCost: known.toFixed(2),
    missingPrices: missing,
    placeMeta: usedPlaceMeta,
  };
}
