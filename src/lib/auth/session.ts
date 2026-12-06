import { cookies } from "next/headers";
import { sealData, unsealData } from "iron-session";
import { randomBytes, createHash } from "node:crypto";
import type { Prisma } from "@/generated/prisma/client";
import { prisma } from "@/lib/prisma";
import { ApiError } from "@/lib/api/errors";

export const publicUser = {
  id: true,
  email: true,
  full_name: true,
  display_name: true,
  phone: true,
  avatar_url: true,
  date_of_birth: true,
  nationality: true,
  gender: true,
  address: true,
  passport_number: true,
  passport_country: true,
  passport_expiry: true,
  has_password: true,
  password_changed_at: true,
  role: true,
  status: true,
  created_at: true,
  updated_at: true,
} as const;
export type Actor = { id: number; role: "USER" | "ADMIN" };
const ttl = 60 * 60 * 24 * 7;
const cookieName = process.env.NODE_ENV === "production" ? "__Host-tripmate_session" : "tripmate_session";
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
function password() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET missing");
  return secret;
}
export function requireSameOrigin(request: Request) {
  const configured = process.env.APP_ORIGIN;
  if (!configured) throw new Error("APP_ORIGIN missing");
  const origin = request.headers.get("origin");
  if (origin !== new URL(configured).origin || request.headers.get("x-tripmate-csrf") !== "1" || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new ApiError(403, "CSRF_REJECTED", "Yêu cầu phải đến từ ứng dụng TripMate");
  }
}
export function getClientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const raw = (forwarded ? forwarded.split(",")[0] : request.headers.get("x-real-ip"))?.trim();
  if (!raw) return "local";
  return raw.replace(/[^a-zA-Z0-9:._-]/g, "").slice(0, 64) || "local";
}

export async function clearSessionCookie() {
  (await cookies()).set(cookieName, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

export async function createSession(userId: number) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + ttl * 1000);
  // Seal first, so a configuration failure cannot leave a live orphan session.
  const sealed = await sealData({ token }, { password: password(), ttl });
  await prisma.user_sessions.create({ data: { user_id: userId, token_hash: digest(token), expires_at: expiresAt } });
  (await cookies()).set(cookieName, sealed, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: ttl, expires: expiresAt });
}

export async function rotateUserSessions(
  userId: number,
  onUpdateInTx?: (tx: Prisma.TransactionClient) => Promise<void>,
) {
  const token = randomBytes(32).toString("hex");
  const expiresAt = new Date(Date.now() + ttl * 1000);
  // Seal first, so a configuration failure cannot revoke active sessions without replacement.
  const sealed = await sealData({ token }, { password: password(), ttl });
  await prisma.$transaction(async (tx) => {
    if (onUpdateInTx) await onUpdateInTx(tx);
    await tx.user_sessions.deleteMany({ where: { user_id: userId } });
    await tx.user_sessions.create({
      data: { user_id: userId, token_hash: digest(token), expires_at: expiresAt },
    });
  });
  (await cookies()).set(cookieName, sealed, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: ttl,
    expires: expiresAt,
  });
}
async function sessionToken() {
  const sealed = (await cookies()).get(cookieName)?.value;
  if (!sealed) return null;
  const data = await unsealData<{ token?: string }>(sealed, { password: password(), ttl });
  return typeof data.token === "string" && /^[a-f0-9]{64}$/.test(data.token) ? data.token : null;
}
export async function currentUser() {
  const token = await sessionToken();
  if (!token) return null;
  const session = await prisma.user_sessions.findUnique({ where: { token_hash: digest(token) }, include: { user: { select: publicUser } } });
  if (!session || session.expires_at <= new Date() || session.user.status !== "ACTIVE") return null;
  return session.user;
}
export async function requireUser(admin = false) {
  const user = await currentUser();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Vui lòng đăng nhập");
  if (admin && user.role !== "ADMIN") throw new ApiError(403, "FORBIDDEN", "Chỉ quản trị viên có quyền truy cập");
  return user;
}
export async function destroySession() {
  const token = await sessionToken();
  if (token) await prisma.user_sessions.deleteMany({ where: { token_hash: digest(token) } });
  await clearSessionCookie();
  return { loggedOut: true };
}

// Database-backed fixed window survives process restarts and multiple workers.
export async function rateLimit(scope: string, identity: string, limit: number, seconds = 900) {
  const now = Date.now();
  const bucket = Math.floor(now / (seconds * 1000));
  const key = digest(scope + ":" + identity + ":" + bucket);
  const row = await prisma.auth_rate_limits.upsert({ where: { key }, create: { key, attempts: 1, expires_at: new Date((bucket + 1) * seconds * 1000) }, update: { attempts: { increment: 1 } } });
  if (row.attempts > limit) throw new ApiError(429, "RATE_LIMITED", "Quá nhiều yêu cầu, vui lòng thử lại sau");
}
