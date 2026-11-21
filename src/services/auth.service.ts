import { hash, verify } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { createSession, publicUser, rateLimit, requireUser, type Actor } from "@/lib/auth/session";
import { ApiError } from "@/lib/api/errors";
import { z } from "zod";
import { registerSchema, loginSchema, profileSchema, dbDate, dateString } from "@/lib/validations/business";

type PublicUserRow = NonNullable<Awaited<ReturnType<typeof requireUser>>>;

export function serializeUserProfile(user: PublicUserRow) {
  return {
    ...user,
    displayName: user.display_name ?? null,
    dateOfBirth: user.date_of_birth ? dateString(user.date_of_birth) : null,
    nationality: user.nationality ?? null,
    gender: user.gender ?? null,
    address: user.address ?? null,
    passportNumber: user.passport_number ?? null,
    passportCountry: user.passport_country ?? null,
    passportExpiry: user.passport_expiry ? dateString(user.passport_expiry) : null,
  };
}

// Unknown users still perform Argon2 verification to reduce timing disclosure.
let dummyHash: Promise<string> | undefined;

export async function register(input: z.infer<typeof registerSchema>) {
  await rateLimit("register-global", "global", 100);
  await rateLimit("register", input.email, 5);
  const password_hash = await hash(input.password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const created = await prisma.users.create({
    data: { email: input.email, full_name: input.fullName ?? "Thành viên TripMate", password_hash },
    select: publicUser,
  });
  return serializeUserProfile(created);
}

export async function login(input: z.infer<typeof loginSchema>) {
  await rateLimit("login-global", "global", 300);
  await rateLimit("login", input.email, 10);
  const user = await prisma.users.findUnique({ where: { email: input.email } });
  dummyHash ??= hash(randomBytes(32).toString("hex"));
  const valid = await verify(user?.password_hash ?? await dummyHash, input.password);
  if (!user || !valid || user.status !== "ACTIVE") throw new ApiError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng");
  await createSession(user.id);
  const row = await prisma.users.findUniqueOrThrow({ where: { id: user.id }, select: publicUser });
  return serializeUserProfile(row);
}

export async function getProfile() {
  const user = await requireUser();
  return serializeUserProfile(user);
}

export async function updateProfile(actor: Actor, input: z.infer<typeof profileSchema>) {
  const updated = await prisma.users.update({
    where: { id: actor.id },
    data: {
      ...(input.fullName !== undefined ? { full_name: input.fullName } : {}),
      ...(input.phone !== undefined ? { phone: input.phone } : {}),
      ...(input.avatarUrl !== undefined ? { avatar_url: input.avatarUrl } : {}),
      ...(input.displayName !== undefined ? { display_name: input.displayName } : {}),
      ...(input.dateOfBirth !== undefined
        ? { date_of_birth: input.dateOfBirth ? dbDate(input.dateOfBirth) : null }
        : {}),
      ...(input.nationality !== undefined ? { nationality: input.nationality } : {}),
      ...(input.gender !== undefined ? { gender: input.gender } : {}),
      ...(input.address !== undefined ? { address: input.address } : {}),
      ...(input.passportNumber !== undefined ? { passport_number: input.passportNumber } : {}),
      ...(input.passportCountry !== undefined ? { passport_country: input.passportCountry } : {}),
      ...(input.passportExpiry !== undefined
        ? { passport_expiry: input.passportExpiry ? dbDate(input.passportExpiry) : null }
        : {}),
    },
    select: publicUser,
  });

  return serializeUserProfile(updated);
}
