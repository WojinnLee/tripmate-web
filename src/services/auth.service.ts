import { hash, verify } from "@node-rs/argon2";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@/lib/prisma";
import {
  clearSessionCookie,
  createSession,
  publicUser,
  rateLimit,
  requireUser,
  rotateUserSessions,
  type Actor,
} from "@/lib/auth/session";
import { getAppOrigin, PROVIDER_LABELS, type OAuthProvider } from "@/lib/auth/oauth";
import {
  getPasswordResetTtlMinutes,
  getSmtpConfigStatus,
  MailConfigurationError,
  MailDeliveryError,
  sendOAuthAccountNoticeEmail,
  sendPasswordResetEmail,
} from "@/lib/mail";
import { ApiError } from "@/lib/api/errors";
import { z } from "zod";
import {
  registerSchema,
  loginSchema,
  profileSchema,
  changePasswordSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  dbDate,
  dateString,
} from "@/lib/validations/business";

type PublicUserRow = NonNullable<Awaited<ReturnType<typeof requireUser>>>;

export function serializeUserProfile(
  user: PublicUserRow,
  oauthProviders: string[] = [],
) {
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
    hasPassword: user.has_password,
    passwordChangedAt: user.password_changed_at
      ? user.password_changed_at.toISOString()
      : null,
    oauthProviders,
  };
}

async function getOAuthProvidersForUser(userId: number): Promise<string[]> {
  const rows = await prisma.user_oauth_accounts.findMany({
    where: { user_id: userId },
    select: { provider: true },
    orderBy: { created_at: "asc" },
  });
  return Array.from(new Set(rows.map((r) => r.provider)));
}

// Unknown users still perform Argon2 verification to reduce timing disclosure.
let dummyHash: Promise<string> | undefined;

export async function register(input: z.infer<typeof registerSchema>) {
  await rateLimit("register-global", "global", 100);
  await rateLimit("register", input.email, 5);
  const password_hash = await hash(input.password, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const created = await prisma.users.create({
    data: {
      email: input.email,
      full_name: input.fullName ?? "Thành viên TripMate",
      password_hash,
      has_password: true,
    },
    select: publicUser,
  });
  return serializeUserProfile(created, []);
}

export async function login(input: z.infer<typeof loginSchema>) {
  await rateLimit("login-global", "global", 300);
  await rateLimit("login", input.email, 10);
  const user = await prisma.users.findUnique({ where: { email: input.email } });
  dummyHash ??= hash(randomBytes(32).toString("hex"));
  const hashToVerify = user && user.has_password ? user.password_hash : await dummyHash;
  const valid = await verify(hashToVerify, input.password).catch(() => false);
  if (!user || !user.has_password || !valid || user.status !== "ACTIVE") {
    throw new ApiError(401, "INVALID_CREDENTIALS", "Email hoặc mật khẩu không đúng");
  }
  await createSession(user.id);
  const [row, providers] = await Promise.all([
    prisma.users.findUniqueOrThrow({ where: { id: user.id }, select: publicUser }),
    getOAuthProvidersForUser(user.id),
  ]);
  return serializeUserProfile(row, providers);
}

export async function getProfile() {
  const user = await requireUser();
  const providers = await getOAuthProvidersForUser(user.id);
  return serializeUserProfile(user, providers);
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

  const providers = await getOAuthProvidersForUser(actor.id);
  return serializeUserProfile(updated, providers);
}

export async function changePassword(
  actor: Actor,
  input: z.infer<typeof changePasswordSchema>,
  clientIp: string,
) {
  await rateLimit("change-password-global", "global", 200);
  await rateLimit("change-password-ip", clientIp, 60);
  await rateLimit("change-password-user", String(actor.id), 5);

  const user = await prisma.users.findUnique({
    where: { id: actor.id },
    select: {
      id: true,
      password_hash: true,
      has_password: true,
      status: true,
      oauth_accounts: { select: { provider: true } },
    },
  });
  if (!user || user.status !== "ACTIVE") {
    throw new ApiError(401, "UNAUTHENTICATED", "Vui lòng đăng nhập");
  }
  if (!user.has_password) {
    const providerLabels = user.oauth_accounts
      .map((a) =>
        a.provider === "google" ? "Google" : a.provider === "facebook" ? "Facebook" : a.provider,
      )
      .join(", ");
    throw new ApiError(
      400,
      "OAUTH_ONLY_ACCOUNT",
      providerLabels
        ? `Tài khoản này đang đăng nhập qua ${providerLabels} và chưa thiết lập mật khẩu. Vui lòng tiếp tục sử dụng ${providerLabels}.`
        : "Tài khoản này chưa thiết lập mật khẩu truyền thống.",
    );
  }

  const currentValid = await verify(user.password_hash, input.currentPassword);
  if (!currentValid) {
    throw new ApiError(400, "INVALID_CURRENT_PASSWORD", "Mật khẩu hiện tại không chính xác");
  }

  const sameAsOld = await verify(user.password_hash, input.newPassword);
  if (sameAsOld) {
    throw new ApiError(
      400,
      "PASSWORD_UNCHANGED",
      "Mật khẩu mới không được trùng với mật khẩu hiện tại",
    );
  }

  const passwordHash = await hash(input.newPassword, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  const now = new Date();

  await rotateUserSessions(actor.id, async (tx) => {
    await tx.users.update({
      where: { id: actor.id },
      data: {
        password_hash: passwordHash,
        has_password: true,
        password_changed_at: now,
      },
    });
  });

  return {
    changed: true,
    passwordChangedAt: now.toISOString(),
    sessionsRotated: true,
  };
}

const TOKEN_INVALID_MESSAGE =
  "Liên kết đặt lại mật khẩu không hợp lệ, đã được sử dụng hoặc đã hết hạn. Vui lòng yêu cầu liên kết mới.";
const FORGOT_PASSWORD_GENERIC_MESSAGE =
  "Nếu email này đã được đăng ký, chúng tôi sẽ gửi hướng dẫn đặt lại mật khẩu.";

function hashResetToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

function formatProviderName(provider: string): string {
  return provider in PROVIDER_LABELS
    ? PROVIDER_LABELS[provider as OAuthProvider]
    : provider;
}

export async function requestPasswordReset(
  input: z.infer<typeof forgotPasswordSchema>,
  request: Request,
  clientIp: string,
) {
  const smtp = getSmtpConfigStatus();
  if (!smtp.configured) {
    throw new ApiError(
      503,
      "EMAIL_SERVICE_UNAVAILABLE",
      "Dịch vụ gửi email khôi phục mật khẩu chưa được cấu hình. Vui lòng liên hệ quản trị viên.",
    );
  }

  await rateLimit("forgot-password-global", "global", 200);
  await rateLimit("forgot-password-ip", clientIp, 15);
  await rateLimit("forgot-password-email", input.email, 3);

  const user = await prisma.users.findUnique({
    where: { email: input.email },
    select: {
      id: true,
      email: true,
      full_name: true,
      status: true,
      has_password: true,
      oauth_accounts: { select: { provider: true } },
    },
  });

  if (!user || user.status !== "ACTIVE") {
    return {
      accepted: true,
      message: FORGOT_PASSWORD_GENERIC_MESSAGE,
    };
  }

  const appOrigin = getAppOrigin(request);

  if (!user.has_password) {
    const providers = Array.from(
      new Set(user.oauth_accounts.map((item) => formatProviderName(item.provider))),
    );
    try {
      await sendOAuthAccountNoticeEmail({
        to: user.email,
        fullName: user.full_name,
        providers,
        loginUrl: `${appOrigin}/?openAuth=1`,
      });
    } catch (err) {
      if (err instanceof MailConfigurationError) {
        throw new ApiError(503, "EMAIL_SERVICE_UNAVAILABLE", err.message);
      }
      throw new ApiError(
        503,
        "EMAIL_DELIVERY_FAILED",
        "Không thể gửi email hướng dẫn lúc này. Vui lòng thử lại sau.",
      );
    }

    return {
      accepted: true,
      message: FORGOT_PASSWORD_GENERIC_MESSAGE,
    };
  }

  const rawToken = randomBytes(32).toString("base64url");
  const tokenHash = hashResetToken(rawToken);
  const ttlMinutes = getPasswordResetTtlMinutes();
  const now = new Date();
  const expiresAt = new Date(now.getTime() + ttlMinutes * 60_000);

  const createdToken = await prisma.$transaction(async (tx) => {
    await tx.password_reset_tokens.updateMany({
      where: {
        user_id: user.id,
        used_at: null,
        revoked_at: null,
      },
      data: { revoked_at: now },
    });

    return tx.password_reset_tokens.create({
      data: {
        user_id: user.id,
        token_hash: tokenHash,
        expires_at: expiresAt,
        requested_ip: clientIp,
      },
      select: { id: true },
    });
  });

  const resetUrl = `${appOrigin}/reset-password?token=${encodeURIComponent(rawToken)}`;
  try {
    await sendPasswordResetEmail({
      to: user.email,
      fullName: user.full_name,
      resetUrl,
      expiresMinutes: ttlMinutes,
    });
  } catch (err) {
    await prisma.password_reset_tokens
      .deleteMany({ where: { id: createdToken.id } })
      .catch(() => {});

    if (err instanceof MailConfigurationError) {
      throw new ApiError(503, "EMAIL_SERVICE_UNAVAILABLE", err.message);
    }
    if (err instanceof MailDeliveryError) {
      throw new ApiError(
        503,
        "EMAIL_DELIVERY_FAILED",
        "Không thể gửi email khôi phục lúc này. Vui lòng thử lại sau.",
      );
    }
    throw new ApiError(
      503,
      "EMAIL_DELIVERY_FAILED",
      "Không thể gửi email khôi phục lúc này. Vui lòng thử lại sau.",
    );
  }

  return {
    accepted: true,
    message: FORGOT_PASSWORD_GENERIC_MESSAGE,
  };
}

export async function verifyPasswordResetToken(token: string, clientIp: string) {
  await rateLimit("reset-verify-ip", clientIp, 40);
  const tokenHash = hashResetToken(token);
  const now = new Date();

  const record = await prisma.password_reset_tokens.findUnique({
    where: { token_hash: tokenHash },
    select: {
      expires_at: true,
      used_at: true,
      revoked_at: true,
      user: { select: { status: true, has_password: true } },
    },
  });

  if (
    !record ||
    record.used_at !== null ||
    record.revoked_at !== null ||
    record.expires_at <= now ||
    record.user.status !== "ACTIVE" ||
    !record.user.has_password
  ) {
    throw new ApiError(400, "INVALID_OR_EXPIRED_TOKEN", TOKEN_INVALID_MESSAGE);
  }

  return {
    valid: true,
    expiresAt: record.expires_at.toISOString(),
  };
}

export async function resetPassword(
  input: z.infer<typeof resetPasswordSchema>,
  clientIp: string,
) {
  await rateLimit("reset-password-ip", clientIp, 20);
  const tokenHash = hashResetToken(input.token);
  const passwordHash = await hash(input.newPassword, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
  const now = new Date();

  await prisma.$transaction(async (tx) => {
    const record = await tx.password_reset_tokens.findUnique({
      where: { token_hash: tokenHash },
      select: {
        id: true,
        user_id: true,
        expires_at: true,
        used_at: true,
        revoked_at: true,
        user: { select: { status: true, has_password: true } },
      },
    });

    if (
      !record ||
      record.used_at !== null ||
      record.revoked_at !== null ||
      record.expires_at <= now ||
      record.user.status !== "ACTIVE" ||
      !record.user.has_password
    ) {
      throw new ApiError(400, "INVALID_OR_EXPIRED_TOKEN", TOKEN_INVALID_MESSAGE);
    }

    const claimed = await tx.password_reset_tokens.updateMany({
      where: {
        id: record.id,
        used_at: null,
        revoked_at: null,
        expires_at: { gt: now },
      },
      data: { used_at: now },
    });
    if (claimed.count !== 1) {
      throw new ApiError(400, "INVALID_OR_EXPIRED_TOKEN", TOKEN_INVALID_MESSAGE);
    }

    await tx.password_reset_tokens.updateMany({
      where: {
        user_id: record.user_id,
        id: { not: record.id },
        used_at: null,
        revoked_at: null,
      },
      data: { revoked_at: now },
    });

    await tx.users.update({
      where: { id: record.user_id },
      data: {
        password_hash: passwordHash,
        has_password: true,
        password_changed_at: now,
      },
    });

    await tx.user_sessions.deleteMany({
      where: { user_id: record.user_id },
    });
  });

  await clearSessionCookie();
  return { reset: true };
}
