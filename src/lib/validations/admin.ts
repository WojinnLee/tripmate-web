import { z } from "zod";
import { id, date, money, currency, quantity, total, note } from "./business";

export const rateSchema = z.strictObject({ roomTypeId: id, date, price: money, currency });
export const roomInventorySchema = z.strictObject({ roomTypeId: id, date, totalRooms: total });
export const tableSchema = z.strictObject({ restaurantId: id, tableCode: z.string().trim().min(1).max(50), capacity: quantity, status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE") });
export const scheduleSchema = z.strictObject({ restaurantId: id, weekday: z.number().int().min(0).max(6), openMinute: z.number().int().min(0).max(1439), closeMinute: z.number().int().min(1).max(1440), maxDuration: z.number().int().min(1).max(1440) }).refine(i => i.openMinute < i.closeMinute);
export const ticketTypeSchema = z.strictObject({ attractionId: id, name: z.string().trim().min(1).max(120), description: note.nullable().optional(), price: money, currency, status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE") });
export const ticketInventorySchema = z.strictObject({ ticketTypeId: id, date, totalQuantity: total });
export const userStatusSchema = z.strictObject({ status: z.enum(["ACTIVE", "DISABLED"]) });

export const placeKindSchema = z.enum(["HOTEL", "RESTAURANT", "ATTRACTION"]);
const optionalShortText = (max = 255) => z.string().trim().max(max).nullable().optional();
const websiteUrl = z.string().trim().max(2048).refine(s => /^https?:\/\//i.test(s), "Website phải bắt đầu bằng http:// hoặc https://").nullable().optional();

const placeBaseFields = {
  name: z.string().trim().min(1).max(255),
  destinationId: id.nullable().optional(),
  description: note.nullable().optional(),
  addressFull: optionalShortText(1000),
  cityRaw: optionalShortText(255),
  provinceRaw: optionalShortText(255),
  districtRaw: optionalShortText(255),
  website: websiteUrl,
  openingHours: optionalShortText(1000),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  starRating: z.number().int().min(0).max(5).nullable().optional(),
  totalRoomCount: z.number().int().min(1).max(100000).nullable().optional(),
  floorCount: z.number().int().min(1).max(500).nullable().optional(),
  cuisineText: optionalShortText(255),
  averageCostPerPerson: money.nullable().optional(),
  categoryId: id.nullable().optional(),
  ticketPrice: money.nullable().optional(),
  priceIsDemo: z.boolean().optional(),
};

const latLngPair = (v: { latitude?: number | null; longitude?: number | null }) =>
  (v.latitude == null) === (v.longitude == null);

export const placeCreateSchema = z.strictObject({
  kind: placeKindSchema,
  ...placeBaseFields,
}).refine(latLngPair, { message: "Cần nhập đồng thời cả vĩ độ và kinh độ", path: ["latitude"] })
  .refine(v => v.kind !== "ATTRACTION" || v.categoryId != null, { message: "Điểm tham quan cần chọn danh mục", path: ["categoryId"] });

export const placeUpdateSchema = z.strictObject({
  kind: placeKindSchema.optional(),
  ...placeBaseFields,
}).refine(latLngPair, { message: "Cần nhập đồng thời cả vĩ độ và kinh độ", path: ["latitude"] });

export const roomTypeSchema = z.strictObject({
  hotelId: id,
  name: z.string().trim().min(1).max(255),
  areaM2: z.number().positive().max(100000).nullable().optional(),
  maxAdults: z.number().int().min(1).max(100).nullable().optional(),
  maxChildren: z.number().int().min(0).max(100).nullable().optional(),
  bedType: optionalShortText(255),
  view: optionalShortText(255),
  referencePrice: money.nullable().optional(),
  currency,
});
