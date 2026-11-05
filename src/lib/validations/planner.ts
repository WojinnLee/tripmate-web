import { z } from "zod";
import { date, id, money, time, tripSchema } from "./business";
export const suggestionSchema = z.strictObject({
  destinationId: id,
  startDate: date,
  endDate: date,
  interests: z
    .array(
      z.enum([
        "Ẩm thực",
        "Biển",
        "Thiên nhiên",
        "Văn hóa",
        "Lịch sử",
        "Nghỉ dưỡng",
      ]),
    )
    .max(6),
  style: z.enum(["Thư giãn", "Cân bằng", "Năng động"]),
  group: z.enum(["Một mình", "Cặp đôi", "Gia đình", "Bạn bè"]),
  adults: z.number().int().min(1).max(100),
  children: z.number().int().min(0).max(100),
  budget: money,
  requirements: z.string().trim().max(1000),
  description: z.string().trim().max(2000),
});
export const itineraryItemSchema = z
  .strictObject({
    placeId: id,
    title: z.string().trim().min(1).max(150),
    note: z.string().max(1500),
    startTime: time,
    endTime: time,
    estimatedCost: money.nullable(),
  })
  .refine((v) => v.endTime > v.startTime, "Giờ kết thúc phải sau giờ bắt đầu");
export const plannedTripSchema = tripSchema.extend({
  destinationId: id,
  requestId: z.uuid(),
  itinerary: z
    .array(z.strictObject({ date, items: z.array(itineraryItemSchema).max(5) }))
    .min(1)
    .max(14),
});
export const createTripSchema = z.union([plannedTripSchema, tripSchema]);
export type SuggestionInput = z.infer<typeof suggestionSchema>;
export type SuggestionItem = {
  placeId: number;
  title: string;
  note: string;
  startTime: string;
  endTime: string;
  estimatedCost: string | null;
};
export type Suggestion = {
  source: "TRIPMATE";
  destination: { id: number; name: string };
  days: { date: string; items: SuggestionItem[] }[];
  warnings: string[];
  totalKnownCost: string;
  missingPrices: number;
};
