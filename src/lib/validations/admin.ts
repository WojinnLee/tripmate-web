import { z } from "zod";
import { id, date, money, currency, quantity, total, note } from "./business";

export const rateSchema = z.strictObject({ roomTypeId: id, date, price: money, currency });
export const roomInventorySchema = z.strictObject({ roomTypeId: id, date, totalRooms: total });
export const tableSchema = z.strictObject({ restaurantId: id, tableCode: z.string().trim().min(1).max(50), capacity: quantity, status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE") });
export const scheduleSchema = z.strictObject({ restaurantId: id, weekday: z.number().int().min(0).max(6), openMinute: z.number().int().min(0).max(1439), closeMinute: z.number().int().min(1).max(1440), maxDuration: z.number().int().min(1).max(1440) }).refine(i => i.openMinute < i.closeMinute);
export const ticketTypeSchema = z.strictObject({ attractionId: id, name: z.string().trim().min(1).max(120), description: note.nullable().optional(), price: money, currency, status: z.enum(["ACTIVE", "INACTIVE"]).default("ACTIVE") });
export const ticketInventorySchema = z.strictObject({ ticketTypeId: id, date, totalQuantity: total });
export const userStatusSchema = z.strictObject({ status: z.enum(["ACTIVE", "DISABLED"]) });
