import { z } from "zod";
import { InvalidInputError } from "@/lib/api/pagination";
import { getPasswordPolicyError } from "@/lib/password-policy";

export const id = z.number().int().min(1).max(2147483647);
export const quantity = z.number().int().min(1).max(1000);
export const total = z.number().int().min(0).max(1000000);
export const text = z.string().trim().min(1).max(150);
export const note = z.string().trim().max(5000);
export const email = z.string().trim().toLowerCase().pipe(z.email().max(254));
export const money = z.string().regex(/^(0|[1-9]\d{0,11})(\.\d{1,2})?$/, "Phải là chuỗi số tiền không âm, tối đa 2 chữ số thập phân");
export const currency = z.literal("VND").default("VND");
export const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(s => {
  const d = new Date(s + "T00:00:00.000Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s && s >= "2000-01-01" && s <= "2100-12-31";
}, "Ngày phải tồn tại, định dạng YYYY-MM-DD (2000–2100)");
export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).transform(s => Number(s.slice(0, 2)) * 60 + Number(s.slice(3)));
export const dbDate = (s: string) => new Date(s + "T00:00:00.000Z");
export const dateString = (d: Date) => d.toISOString().slice(0, 10);
export const dayNumber = (start: Date, current: Date) => Math.round((current.getTime() - start.getTime()) / 86400000) + 1;
export function datesBetween(start: string, end: string, inclusive = false, max = 31) {
  const a = dbDate(start), b = dbDate(end);
  const count = (b.getTime() - a.getTime()) / 86400000 + (inclusive ? 1 : 0);
  if (count < 1 || count > max) throw new InvalidInputError("Khoảng ngày phải từ 1 đến " + max + " ngày");
  return Array.from({ length: count }, (_, i) => new Date(a.getTime() + i * 86400000));
}
export function futureDate(value: string, minute?: number) {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const get = (key: string) => parts.find(p => p.type === key)!.value;
  const today = `${get("year")}-${get("month")}-${get("day")}`;
  if (value < today || (value === today && minute !== undefined && minute <= Number(get("hour")) * 60 + Number(get("minute")))) throw new InvalidInputError("Không thể đặt dịch vụ trong quá khứ (giờ Việt Nam)");
}
const guestPair = (value: { adults?: number; children?: number }) => (value.adults === undefined) === (value.children === undefined);
const guestPairMessage = { message: "Cần gửi đồng thời số người lớn và trẻ em", path: ["adults"] };
const expectedQuote = z.string().regex(/^[a-f0-9]{64}$/).optional();
export const hotelQuery = z.strictObject({ checkIn: date, checkOut: date, quantity: z.coerce.number().int().min(1).max(100).default(1), adults: z.coerce.number().int().min(1).max(1000).optional(), children: z.coerce.number().int().min(0).max(1000).optional() }).refine(guestPair, guestPairMessage);
export const restaurantQuery = z.strictObject({ date, startTime: time, endTime: time, guestCount: z.coerce.number().int().min(1).max(1000) });
export const ticketQuery = z.strictObject({ date, quantity: z.coerce.number().int().min(1).max(1000).default(1), ticketTypeId: z.coerce.number().int().positive().optional() });
export const bookingSchema = z.strictObject({
  contactName: z.string().trim().min(1).max(120), contactEmail: email, contactPhone: z.string().trim().regex(/^\+?[0-9 ()-]{6,30}$/),
  expectedTotal: money.optional(),
  items: z.array(z.discriminatedUnion("serviceType", [
    z.strictObject({ serviceType: z.literal("HOTEL"), placeId: id, roomTypeId: id, checkIn: date, checkOut: date, quantity: z.number().int().min(1).max(100), adults: z.number().int().min(1).max(1000).optional(), children: z.number().int().min(0).max(1000).optional(), expectedQuote }).refine(guestPair, guestPairMessage),
    z.strictObject({ serviceType: z.literal("RESTAURANT"), placeId: id, tableId: id, date, startTime: time, endTime: time, guestCount: quantity, expectedQuote }),
    z.strictObject({ serviceType: z.literal("ATTRACTION"), placeId: id, ticketTypeId: id, date, quantity, expectedQuote }),
  ])).min(1).max(10),
});
export type BookingInput = z.infer<typeof bookingSchema>;
export const profileSchema = z.strictObject({
  fullName: z.string().trim().min(1).max(120).optional(),
  phone: z.string().trim().regex(/^\+?[0-9 ()-]{6,30}$/).nullable().optional(),
  avatarUrl: z.url().max(2048).refine(s => s.startsWith("https://"), "URL phải dùng HTTPS").nullable().optional(),
  displayName: z.string().trim().max(80).nullable().optional(),
  dateOfBirth: date.nullable().optional(),
  nationality: z.string().trim().max(80).nullable().optional(),
  gender: z.enum(["Nam", "Nữ", "Khác", "Không muốn tiết lộ"]).nullable().optional(),
  address: z.string().trim().max(255).nullable().optional(),
  passportNumber: z.string().trim().max(40).nullable().optional(),
  passportCountry: z.string().trim().max(80).nullable().optional(),
  passportExpiry: date.nullable().optional(),
}).refine(v => Object.keys(v).length > 0);
export const registerSchema = z.strictObject({ email, password: z.string().min(8).max(12), fullName: z.string().trim().min(1).max(120).default("Thành viên TripMate") });
export const loginSchema = z.strictObject({ email, password: z.string().min(1).max(128) });
export const newPasswordSchema = z.string().superRefine((value, ctx) => {
  const err = getPasswordPolicyError(value);
  if (err) ctx.addIssue({ code: "custom", message: err });
});
export const changePasswordSchema = z
  .strictObject({
    currentPassword: z.string().min(1, "Vui lòng nhập mật khẩu hiện tại").max(128),
    newPassword: newPasswordSchema,
    confirmPassword: z.string().min(1, "Vui lòng xác nhận mật khẩu mới").max(128),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirmPassword"],
  })
  .refine((v) => v.newPassword !== v.currentPassword, {
    message: "Mật khẩu mới không được trùng với mật khẩu hiện tại",
    path: ["newPassword"],
  });

export const forgotPasswordSchema = z.strictObject({
  email,
});

export const verifyResetTokenSchema = z.strictObject({
  token: z.string().trim().min(20, "Liên kết không hợp lệ").max(128, "Liên kết không hợp lệ"),
});

export const resetPasswordSchema = z
  .strictObject({
    token: z.string().trim().min(20, "Liên kết không hợp lệ").max(128, "Liên kết không hợp lệ"),
    newPassword: newPasswordSchema,
    confirmPassword: z.string().min(1, "Vui lòng xác nhận mật khẩu mới").max(128),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    message: "Mật khẩu xác nhận không khớp",
    path: ["confirmPassword"],
  });
export const tripSchema = z.strictObject({ title: text, description: note.nullable().optional(), destinationId: id.nullable().optional(), startDate: date, endDate: date, estimatedBudget: money.default("0"), currency, status: z.enum(["DRAFT", "PLANNED", "COMPLETED"]).default("DRAFT") });
export const tripPatchSchema = tripSchema.partial().extend({ estimatedBudget: money.optional(), currency: z.literal("VND").optional(), status: z.enum(["DRAFT", "PLANNED", "COMPLETED"]).optional() }).refine(v => Object.keys(v).length > 0);
export const daySchema = z.strictObject({ date, note: note.nullable().optional() });
export const dayPatchSchema = z.strictObject({ note: note.nullable() });
export const itemSchema = z.strictObject({ placeId: id.nullable().optional(), title: text, note: note.nullable().optional(), startTime: time.nullable().optional(), endTime: time.nullable().optional(), estimatedCost: money.default("0"), actualCost: money.nullable().optional(), sortOrder: total.optional() });
export const itemPatchSchema = itemSchema.partial().extend({ estimatedCost: money.optional() }).refine(v => Object.keys(v).length > 0);
export const reorderSchema = z.strictObject({ dayId: id, itemIds: z.array(id).max(500) });
export const memberSchema = z.strictObject({
  userId: id.optional(),
  email: email.optional(),
  role: z.enum(["EDITOR", "VIEWER"]),
}).refine(v => (v.userId !== undefined) !== (v.email !== undefined), {
  message: "Cần cung cấp userId hoặc email thành viên",
});
export const paymentSchema = z.strictObject({ method: z.enum(["PAY_AT_SERVICE", "INTERNAL"]) });
export const paymentStatusSchema = z.strictObject({ status: z.enum(["PAID", "FAILED", "REFUNDED"]), reference: z.string().trim().min(3).max(100).optional(), note: z.string().trim().min(1).max(500) });
export const bookingStatusSchema = z.strictObject({ status: z.enum(["CONFIRMED", "CANCELLED", "COMPLETED"]), note: z.string().trim().min(1).max(500) });

export function queryObject(request: Request) {
  const params = new URL(request.url).searchParams;
  for (const key of params.keys()) if (params.getAll(key).length > 1) throw new InvalidInputError("Tham số bị lặp: " + key);
  return Object.fromEntries(params);
}
