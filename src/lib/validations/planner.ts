import { z } from "zod";
import type { GeminiFailureReason } from "@/lib/ai/gemini";
import { date, id, money, time, tripSchema } from "./business";

export type { GeminiFailureReason };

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
    placeId: id.nullable().optional(),
    title: z.string().trim().min(1).max(150),
    note: z.string().max(1500),
    startTime: time,
    endTime: time,
    estimatedCost: money.nullable(),
  })
  .refine((v) => v.endTime > v.startTime, "Giờ kết thúc phải sau giờ bắt đầu");

export const plannedTripSchema = tripSchema.extend({
  destinationId: id.nullable().optional(),
  requestId: z.uuid(),
  itinerary: z
    .array(z.strictObject({ date, items: z.array(itineraryItemSchema).max(10) }))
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
export type SuggestionSource = "GEMINI" | "TRIPMATE_AI";
export type SuggestionPlaceMeta = {
  kind: "HOTEL" | "RESTAURANT" | "ATTRACTION";
  category: string | null;
  address: string | null;
  imageUrl: string | null;
  hasCoordinates: boolean;
  reasons?: string[];
};
export type Suggestion = {
  source: SuggestionSource;
  model?: string | null;
  fallbackReason?: GeminiFailureReason | null;
  fallbackMessage?: string | null;
  aiSummary: string;
  destination: { id: number; name: string };
  days: { date: string; items: SuggestionItem[] }[];
  warnings: string[];
  totalKnownCost: string;
  missingPrices: number;
  overBudget?: boolean;
  placeMeta?: Record<number, SuggestionPlaceMeta>;
};

export const geminiSuggestionOutputSchema = z.object({
  aiSummary: z.string().trim().min(1).max(1500),
  days: z
    .array(
      z.object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        items: z
          .array(
            z.object({
              placeId: z.coerce.number().int().positive(),
              title: z.string().trim().min(1).max(200),
              startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
              endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
              note: z.string().trim().max(1200).optional().default(""),
            }),
          )
          .max(10),
      }),
    )
    .min(1)
    .max(14),
});

export const geminiChatOutputSchema = z.object({
  reply: z.string().trim().min(1).max(2000),
  needsClarification: z.boolean().optional().default(false),
  memory: z
    .object({
      destinationName: z.string().trim().max(100).nullable().optional(),
      destinationId: z.number().int().positive().nullable().optional(),
      days: z.number().int().min(1).max(14).nullable().optional(),
      companions: z.string().trim().max(80).nullable().optional(),
      budgetVnd: z.number().min(0).max(999999999999).nullable().optional(),
      preferences: z.array(z.string().trim().max(100)).max(12).optional(),
      dislikes: z.array(z.string().trim().max(100)).max(12).optional(),
    })
    .optional(),
  itinerary: z
    .object({
      destinationName: z.string().trim().max(100).optional(),
      companions: z.string().trim().max(80).optional(),
      userBudgetVnd: z.number().min(0).max(999999999999).nullable().optional(),
      summaryText: z.string().trim().max(1500).optional(),
      days: z
        .array(
          z.object({
            dayNumber: z.number().int().min(1).max(14).optional(),
            label: z.string().trim().max(50).optional(),
            activities: z
              .array(
                z.object({
                  period: z.enum(["Sáng", "Chiều", "Tối"]).optional().default("Sáng"),
                  startTime: z.string().trim().max(10),
                  endTime: z.string().trim().max(10),
                  title: z.string().trim().min(1).max(200),
                  note: z.string().trim().max(1500).optional().default(""),
                  tags: z.array(z.string().trim().max(50)).max(4).optional().default([]),
                  estimatedCostVnd: z.coerce
                    .number()
                    .min(0)
                    .max(999999999999)
                    .optional()
                    .default(0),
                  placeId: z.coerce.number().int().nullable().optional().default(null),
                }),
              )
              .max(8),
          }),
        )
        .min(1)
        .max(14),
    })
    .nullable()
    .optional(),
});

export const chatMemorySchema = z.strictObject({
  destinationName: z.string().trim().max(100).nullable().optional(),
  destinationId: z.number().int().positive().nullable().optional(),
  days: z.number().int().min(1).max(14).nullable().optional(),
  companions: z.string().trim().max(80).nullable().optional(),
  budgetVnd: z.number().min(0).max(999999999999).nullable().optional(),
  preferences: z.array(z.string().trim().max(100)).max(12).optional(),
  dislikes: z.array(z.string().trim().max(100)).max(12).optional(),
});

export const chatPlannerSchema = z.strictObject({
  messages: z
    .array(
      z.strictObject({
        role: z.enum(["user", "assistant"]),
        content: z.string().trim().min(1).max(2000),
      }),
    )
    .min(1)
    .max(24),
  memory: chatMemorySchema.optional(),
});

export type ChatMemory = {
  destinationName: string | null;
  destinationId: number | null;
  days: number | null;
  companions: string | null;
  budgetVnd: number | null;
  preferences: string[];
  dislikes: string[];
};

export type ChatTimelineActivity = {
  period: "Sáng" | "Chiều" | "Tối";
  startTime: string;
  endTime: string;
  title: string;
  note: string;
  tags: string[];
  estimatedCostVnd: number;
  placeId: number | null;
  serviceKind: "HOTEL" | "RESTAURANT" | "ATTRACTION" | null;
  placeName?: string | null;
  placeAddress?: string | null;
};

export type ChatItineraryDay = {
  dayNumber: number;
  label: string;
  activities: ChatTimelineActivity[];
};

export type ChatItinerary = {
  destinationName: string;
  destinationId: number | null;
  daysCount: number;
  companions: string;
  userBudgetVnd: number | null;
  totalEstimatedVnd: number;
  withinBudget: boolean;
  summaryText: string;
  days: ChatItineraryDay[];
};

export type ChatPlannerResponse = {
  source: SuggestionSource;
  model?: string | null;
  fallbackReason?: GeminiFailureReason | null;
  fallbackMessage?: string | null;
  reply: string;
  memory: ChatMemory;
  needsClarification: boolean;
  itinerary: ChatItinerary | null;
};
