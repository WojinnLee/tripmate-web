import { hash, verify } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { createSession, publicUser, rateLimit, type Actor } from "@/lib/auth/session";
import { ApiError } from "@/lib/api/errors";
import { z } from "zod";
import { registerSchema, loginSchema, profileSchema } from "@/lib/validations/business";

// Unknown users still perform Argon2 verification to reduce timing disclosure.
let dummyHash: Promise<string> | undefined;
export async function register(input: z.infer<typeof registerSchema>) {
  await rateLimit("register-global", "global", 100);
  await rateLimit("register", input.email, 5);
  const password_hash = await hash(input.password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  return prisma.users.create({ data: { email: input.email, full_name: input.fullName ?? "Thành viên TripMate", password_hash }, select: publicUser });
}
export async function login(input: z.infer<typeof loginSchema>) {
  await rateLimit("login-global", "global", 300);
  await rateLimit("login", input.email, 10);
  const user = await prisma.users.findUnique({ where: { email: input.email } });
  dummyHash ??= hash(randomBytes(32).toString("hex"));
  const valid = await verify(user?.password_hash ?? await dummyHash, input.password);
  if (!user || !valid || user.status !== "ACTIVE") throw new ApiError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng");
  await createSession(user.id);
  return prisma.users.findUniqueOrThrow({ where: { id: user.id }, select: publicUser });
}
export function updateProfile(actor: Actor, input: z.infer<typeof profileSchema>) {
  return prisma.users.update({ where: { id: actor.id }, data: { full_name: input.fullName, phone: input.phone, avatar_url: input.avatarUrl }, select: publicUser });
}
