import { z } from "zod";

export const TRAVEL_INTERESTS = [
  "Ẩm thực",
  "Biển",
  "Thiên nhiên",
  "Văn hóa",
  "Lịch sử",
  "Nghỉ dưỡng",
] as const;

export const TRAVEL_STYLES = ["Thư giãn", "Cân bằng", "Năng động"] as const;

export const TRAVEL_GROUPS = [
  "Một mình",
  "Cặp đôi",
  "Gia đình",
  "Bạn bè",
] as const;

export const BUDGET_TIERS = ["ECONOMY", "MODERATE", "LUXURY"] as const;

export const TRAVEL_DISLIKES = [
  "Tránh chỗ quá đông đúc",
  "Tránh nơi ồn ào",
  "Hạn chế di chuyển xa",
] as const;

export type TravelInterest = (typeof TRAVEL_INTERESTS)[number];
export type TravelStyle = (typeof TRAVEL_STYLES)[number];
export type TravelGroup = (typeof TRAVEL_GROUPS)[number];
export type BudgetTier = (typeof BUDGET_TIERS)[number];
export type TravelDislike = (typeof TRAVEL_DISLIKES)[number];
export type RecommendationMode = "PERSONALIZED" | "COLD_START";

export const INTEREST_KEYWORDS: Record<TravelInterest, string[]> = {
  "Ẩm thực": [
    "ẩm thực",
    "food",
    "đặc sản",
    "hải sản",
    "quán ngon",
    "cafe",
    "cà phê",
    "bún",
    "phở",
    "lẩu",
    "bbq",
    "món ngon",
    "buffet",
  ],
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
  "Văn hóa": [
    "culture",
    "cultural",
    "museum",
    "văn hóa",
    "bảo tàng",
    "làng nghề",
    "chùa",
    "đền",
  ],
  "Lịch sử": [
    "historic",
    "history",
    "di tích",
    "lịch sử",
    "heritage",
    "cố đô",
    "hoàng thành",
    "lăng",
  ],
  "Nghỉ dưỡng": ["resort", "spa", "nghỉ dưỡng", "thư giãn", "khách sạn", "villa"],
};

export const BUDGET_TIER_LABELS: Record<BudgetTier, string> = {
  ECONOMY: "Tiết kiệm",
  MODERATE: "Cân bằng",
  LUXURY: "Cao cấp",
};

export const travelPreferencesSchema = z.strictObject({
  preferredInterests: z.array(z.enum(TRAVEL_INTERESTS)).max(6),
  travelStyle: z.enum(TRAVEL_STYLES),
  defaultGroup: z.enum(TRAVEL_GROUPS),
  budgetTier: z.enum(BUDGET_TIERS),
  dislikes: z.array(z.enum(TRAVEL_DISLIKES)).max(3),
  preferredDestinationIds: z
    .array(z.number().int().positive())
    .max(5)
    .optional()
    .default([]),
});

export type TravelPreferencesInput = z.infer<typeof travelPreferencesSchema>;

export type TravelPreferences = {
  preferredInterests: TravelInterest[];
  travelStyle: TravelStyle;
  defaultGroup: TravelGroup;
  budgetTier: BudgetTier;
  dislikes: TravelDislike[];
  preferredDestinationIds: number[];
  isConfigured: boolean;
  updatedAt: string | null;
};

export const DEFAULT_TRAVEL_PREFERENCES: TravelPreferences = {
  preferredInterests: [],
  travelStyle: "Cân bằng",
  defaultGroup: "Cặp đôi",
  budgetTier: "MODERATE",
  dislikes: [],
  preferredDestinationIds: [],
  isConfigured: false,
  updatedAt: null,
};
