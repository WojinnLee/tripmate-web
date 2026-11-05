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
} from "@/lib/validations/planner";
export function plannerDestinations() {
  return prisma.destinations.findMany({
    where: { places: { some: {} } },
    select: { id: true, name: true },
    orderBy: { name: "asc" },
    take: 100,
  });
}
const keywords: Record<string, string[]> = {
  Biển: ["biển", "beach", "island", "đảo"],
  "Thiên nhiên": [
    "nature",
    "natural",
    "thiên nhiên",
    "park",
    "núi",
    "waterfall",
  ],
  "Văn hóa": ["culture", "cultural", "museum", "văn hóa", "bảo tàng"],
  "Lịch sử": ["historic", "history", "di tích", "lịch sử", "heritage"],
  "Nghỉ dưỡng": ["resort", "spa"],
};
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
  const groups = await Promise.all(
    ["HOTEL", "RESTAURANT", "ATTRACTION"].map((kind) =>
      prisma.places.findMany({
        where: { destination_id: destination.id, kind },
        take: 40,
        orderBy: { id: "asc" },
        select: {
          id: true,
          name: true,
          kind: true,
          latitude: true,
          longitude: true,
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
        },
      }),
    ),
  );
  const [hotels, restaurants, attractions] = groups;
  if (!groups.some((g) => g.length))
    conflict("Điểm đến chưa có địa điểm để gợi ý.");
  const score = (p: (typeof attractions)[number]) => {
    const category =
      `${p.attraction_details?.attraction_categories.name ?? ""} ${p.attraction_details?.attraction_categories.code ?? ""}`.toLowerCase();
    return input.interests.reduce(
      (sum, interest) =>
        sum +
        Number((keywords[interest] ?? []).some((k) => category.includes(k))),
      0,
    );
  };
  const perActivityBudget = new Prisma.Decimal(input.budget).div(
    Math.max(1, dates.length * 2),
  );
  const withinBudget = (p: (typeof attractions)[number]) => {
    const ticket = p.attraction_details?.ticket_types[0];
    return ticket &&
      Number(input.budget) > 0 &&
      ticket.price.mul(input.adults + input.children).lte(perActivityBudget)
      ? 1
      : 0;
  };
  attractions.sort(
    (a, b) =>
      score(b) - score(a) || withinBudget(b) - withinBudget(a) || a.id - b.id,
  );
  const warnings = [
    "Giờ hoạt động chỉ là đề xuất; cần xác nhận giờ mở cửa và khả dụng trước khi đi.",
    "Sở thích chỉ đối chiếu danh mục tham quan và loại nhà hàng; chưa có đủ thuộc tính cho mọi sở thích.",
    "Mô tả tự nhiên và yêu cầu đặc biệt được lưu để bạn tham khảo; chưa có AI diễn giải hoặc kiểm chứng các yêu cầu này.",
    "Chưa tối ưu quãng đường; không suy đoán khoảng cách khi thiếu tọa độ.",
    "Chưa tính tiền ăn, phòng, di chuyển; bạn có thể nhập chi phí ước tính cho từng hoạt động.",
  ];
  const total = new Prisma.Decimal(0);
  let known = total,
    missing = 0;
  let attractionIndex = 0,
    restaurantIndex = 0;
  const days: Suggestion["days"] = [];
  for (const [index, date] of dates.entries()) {
    const items: SuggestionItem[] = [];
    const candidates: {
      place: (typeof attractions)[number];
      start: string;
      end: string;
    }[] = [];
    const count =
      input.style === "Thư giãn" ? 1 : input.style === "Năng động" ? 3 : 2;
    for (let i = 0; i < count && attractionIndex < attractions.length; i++)
      candidates.push({
        place: attractions[attractionIndex++],
        start: ["09:00", "14:00", "16:00"][i],
        end: ["11:00", "16:00", "18:00"][i],
      });
    if (restaurantIndex < restaurants.length)
      candidates.push({
        place: restaurants[restaurantIndex++],
        start: "12:00",
        end: "13:00",
      });
    if (index === 0 && hotels.length && dates.length > 1)
      candidates.push({ place: hotels[0], start: "19:00", end: "20:00" });
    for (const { place, start, end } of candidates) {
      // A named configured ticket provides an explicit, editable estimate, never a booking quote.
      const ticket = place.attraction_details?.ticket_types[0];
      const estimate = ticket?.price.mul(input.adults + input.children);
      const cost =
        estimate && estimate.lte("999999999999.99")
          ? estimate.toFixed(2)
          : null;
      if (cost == null) missing++;
      else known = known.plus(cost);
      items.push({
        placeId: place.id,
        title: place.name.slice(0, 150),
        startTime: start,
        endTime: end,
        estimatedCost: cost,
        note: `${place.kind === "HOTEL" ? "Gợi ý nơi nghỉ; chưa chọn phòng hay đặt chỗ." : "Địa điểm từ danh mục TripMate; chưa đặt dịch vụ."}${place.latitude == null || place.longitude == null ? " Thiếu tọa độ." : ""}${cost ? ` Dự toán từ giá vé cấu hình: ${ticket!.name}, giả định ${input.adults + input.children} vé cùng đơn giá; chưa xác nhận loại vé phù hợp từng người hay tồn vé.` : " Chưa có giá cho lựa chọn cụ thể; có thể nhập dự toán của bạn."}`,
      });
    }
    items.sort((a, b) => a.startTime.localeCompare(b.startTime));
    days.push({ date: dateString(date), items });
  }
  if (days.some((d) => !d.items.length))
    warnings.push(
      "Chưa đủ địa điểm khác nhau cho mọi ngày; các ngày trống được giữ để bạn điều chỉnh.",
    );
  return {
    source: "TRIPMATE",
    destination,
    days,
    warnings,
    totalKnownCost: known.toFixed(2),
    missingPrices: missing,
  };
}
