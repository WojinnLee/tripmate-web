import { z } from "zod";
import { id } from "./business";

export const reviewUpsertSchema = z.strictObject({
  rating: z.number().int().min(1, "Điểm đánh giá từ 1 đến 5 sao").max(5, "Điểm đánh giá từ 1 đến 5 sao"),
  comment: z
    .string()
    .trim()
    .min(5, "Nhận xét cần tối thiểu 5 ký tự")
    .max(2000, "Nhận xét tối đa 2000 ký tự"),
  bookingId: id.nullable().optional(),
});

export const favoriteToggleSchema = z.strictObject({
  placeId: id,
  favorite: z.boolean().optional(),
});

export const adminReviewPatchSchema = z.strictObject({
  status: z.enum(["VISIBLE", "HIDDEN"]),
});
