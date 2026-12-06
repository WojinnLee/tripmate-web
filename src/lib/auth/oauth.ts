import { createHmac, createPrivateKey, createPublicKey, createVerify, randomBytes, sign as cryptoSign, type JsonWebKey as CryptoJsonWebKey } from "node:crypto";
import { hash } from "@node-rs/argon2";
import { sealData, unsealData } from "iron-session";
import { cookies } from "next/headers";
import { ApiError } from "@/lib/api/errors";
import { createSession, publicUser, rateLimit } from "@/lib/auth/session";
import { prisma } from "@/lib/prisma";

export type OAuthProvider = "google" | "apple" | "facebook";

export const OAUTH_PROVIDERS: readonly OAuthProvider[] = ["google", "apple", "facebook"] as const;

export const PROVIDER_LABELS: Record<OAuthProvider, string> = {
  google: "Google",
  apple: "Apple",
  facebook: "Facebook",
};

const STATE_COOKIE_PREFIX = process.env.NODE_ENV === "production" ? "__Host-tripmate_oauth_" : "tripmate_oauth_";
const STATE_TTL_SECONDS = 600; // 10 minutes

export function isOAuthProvider(value: string): value is OAuthProvider {
  return (OAUTH_PROVIDERS as readonly string[]).includes(value);
}

function getSessionSecret(): string {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("SESSION_SECRET missing");
  }
  return secret;
}

export function getAppOrigin(request?: Request): string {
  const configured = process.env.APP_ORIGIN?.trim();
  if (configured) {
    return new URL(configured).origin;
  }
  if (request) {
    return new URL(request.url).origin;
  }
  return "http://localhost:3000";
}

export function getCallbackUrl(provider: OAuthProvider, request?: Request): string {
  const envOverride =
    provider === "google"
      ? process.env.GOOGLE_REDIRECT_URI
      : provider === "apple"
        ? process.env.APPLE_REDIRECT_URI
        : process.env.FACEBOOK_REDIRECT_URI;
  if (envOverride?.trim()) {
    return envOverride.trim();
  }
  return `${getAppOrigin(request)}/api/auth/oauth/${provider}/callback`;
}

export type ProviderStatus = {
  configured: boolean;
  label: string;
  missingEnv: string[];
};

export function getOAuthProvidersStatus(): Record<OAuthProvider, ProviderStatus> {
  const googleMissing: string[] = [];
  if (!process.env.GOOGLE_CLIENT_ID?.trim()) googleMissing.push("GOOGLE_CLIENT_ID");
  if (!process.env.GOOGLE_CLIENT_SECRET?.trim()) googleMissing.push("GOOGLE_CLIENT_SECRET");

  const facebookMissing: string[] = [];
  if (!process.env.FACEBOOK_CLIENT_ID?.trim()) facebookMissing.push("FACEBOOK_CLIENT_ID");
  if (!process.env.FACEBOOK_CLIENT_SECRET?.trim()) facebookMissing.push("FACEBOOK_CLIENT_SECRET");

  const appleMissing: string[] = [];
  if (!process.env.APPLE_CLIENT_ID?.trim()) appleMissing.push("APPLE_CLIENT_ID");
  const hasAppleClientSecret = Boolean(process.env.APPLE_CLIENT_SECRET?.trim());
  const hasAppleKeyParts =
    Boolean(process.env.APPLE_TEAM_ID?.trim()) &&
    Boolean(process.env.APPLE_KEY_ID?.trim()) &&
    Boolean(process.env.APPLE_PRIVATE_KEY?.trim());
  if (!hasAppleClientSecret && !hasAppleKeyParts) {
    if (!process.env.APPLE_TEAM_ID?.trim()) appleMissing.push("APPLE_TEAM_ID");
    if (!process.env.APPLE_KEY_ID?.trim()) appleMissing.push("APPLE_KEY_ID");
    if (!process.env.APPLE_PRIVATE_KEY?.trim()) appleMissing.push("APPLE_PRIVATE_KEY (hoặc APPLE_CLIENT_SECRET)");
  }

  return {
    google: {
      configured: googleMissing.length === 0,
      label: PROVIDER_LABELS.google,
      missingEnv: googleMissing,
    },
    apple: {
      configured: appleMissing.length === 0,
      label: PROVIDER_LABELS.apple,
      missingEnv: appleMissing,
    },
    facebook: {
      configured: facebookMissing.length === 0,
      label: PROVIDER_LABELS.facebook,
      missingEnv: facebookMissing,
    },
  };
}

type OAuthStatePayload = {
  state: string;
  nonce: string;
  provider: OAuthProvider;
  mode: "popup" | "redirect";
  returnTo: string;
};

function sanitizeReturnTo(returnTo: string | null | undefined): string {
  if (!returnTo || typeof returnTo !== "string") return "/";
  const trimmed = returnTo.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return "/";
  return trimmed.slice(0, 500);
}

export async function createOAuthAuthorizationRedirect(
  provider: OAuthProvider,
  request: Request,
): Promise<string> {
  const statuses = getOAuthProvidersStatus();
  const status = statuses[provider];
  if (!status.configured) {
    throw new ApiError(
      503,
      "OAUTH_NOT_CONFIGURED",
      provider === "apple"
        ? "Đăng nhập bằng Apple hiện đang phát triển."
        : `Đăng nhập bằng ${status.label} chưa được cấu hình (${status.missingEnv.join(", ")}). Vui lòng cấu hình trong file .env.local.`,
    );
  }

  const reqUrl = new URL(request.url);
  const mode = reqUrl.searchParams.get("mode") === "redirect" ? "redirect" : "popup";
  const returnTo = sanitizeReturnTo(reqUrl.searchParams.get("returnTo"));

  const state = randomBytes(24).toString("hex");
  const nonce = randomBytes(16).toString("hex");
  const callbackUrl = getCallbackUrl(provider, request);

  const sealed = await sealData(
    { state, nonce, provider, mode, returnTo } satisfies OAuthStatePayload,
    { password: getSessionSecret(), ttl: STATE_TTL_SECONDS },
  );

  // Apple uses response_mode=form_post (cross-site POST) when requesting name/email,
  // or response_mode=query when requesting openid email without form_post.
  // Using sameSite: "none" in production HTTPS or "lax" with GET query redirect ensures cookie delivery.
  const isProd = process.env.NODE_ENV === "production";
  (await cookies()).set(`${STATE_COOKIE_PREFIX}${provider}`, sealed, {
    httpOnly: true,
    secure: isProd,
    sameSite: provider === "apple" && isProd ? "none" : "lax",
    path: "/",
    maxAge: STATE_TTL_SECONDS,
  });

  if (provider === "google") {
    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", process.env.GOOGLE_CLIENT_ID!.trim());
    url.searchParams.set("redirect_uri", callbackUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", state);
    url.searchParams.set("nonce", nonce);
    url.searchParams.set("prompt", "select_account");
    return url.toString();
  }

  if (provider === "facebook") {
    const url = new URL("https://www.facebook.com/v20.0/dialog/oauth");
    url.searchParams.set("client_id", process.env.FACEBOOK_CLIENT_ID!.trim());
    url.searchParams.set("redirect_uri", callbackUrl);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "email,public_profile");
    url.searchParams.set("state", state);
    url.searchParams.set("auth_type", "rerequest");
    return url.toString();
  }

  // Apple Sign In
  // Using response_mode=form_post if response_type includes scope name/email,
  // We also encode state into a signed token so even on localhost HTTP where SameSite=Lax blocks cross-site POST cookies, state & nonce can be verified cryptographically!
  const url = new URL("https://appleid.apple.com/auth/authorize");
  url.searchParams.set("client_id", process.env.APPLE_CLIENT_ID!.trim());
  url.searchParams.set("redirect_uri", callbackUrl);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("response_mode", "form_post");
  url.searchParams.set("scope", "name email");
  url.searchParams.set("state", sealed);
  url.searchParams.set("nonce", nonce);
  return url.toString();
}

export async function verifyOAuthState(
  provider: OAuthProvider,
  receivedState: string | null,
): Promise<OAuthStatePayload> {
  if (!receivedState) {
    throw new ApiError(400, "OAUTH_INVALID_STATE", "Thiếu mã xác thực phiên OAuth (state). Vui lòng thử lại.");
  }

  const cookieStore = await cookies();
  const cookieKey = `${STATE_COOKIE_PREFIX}${provider}`;
  const sealedCookie = cookieStore.get(cookieKey)?.value;

  // Clear state cookie immediately to prevent replay
  cookieStore.set(cookieKey, "", {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });

  // For Apple form_post, cross-site POST might not send SameSite=Lax cookie on HTTP localhost,
  // so receivedState itself is the iron-session sealed payload (or matches the cookie).
  if (provider === "apple") {
    const payload = await unsealData<Partial<OAuthStatePayload>>(receivedState, {
      password: getSessionSecret(),
      ttl: STATE_TTL_SECONDS,
    });
    if (!payload || payload.provider !== "apple" || !payload.state || !payload.nonce) {
      throw new ApiError(400, "OAUTH_INVALID_STATE", "Phiên đăng nhập Apple đã hết hạn hoặc không hợp lệ. Vui lòng thử lại.");
    }
    return {
      state: payload.state,
      nonce: payload.nonce,
      provider: "apple",
      mode: payload.mode === "redirect" ? "redirect" : "popup",
      returnTo: sanitizeReturnTo(payload.returnTo),
    };
  }

  if (!sealedCookie) {
    throw new ApiError(400, "OAUTH_STATE_MISSING", "Phiên đăng nhập đã hết hạn hoặc trình duyệt chặn cookie. Vui lòng thử lại.");
  }

  const payload = await unsealData<Partial<OAuthStatePayload>>(sealedCookie, {
    password: getSessionSecret(),
    ttl: STATE_TTL_SECONDS,
  });

  if (!payload || payload.provider !== provider || payload.state !== receivedState || !payload.nonce) {
    throw new ApiError(400, "OAUTH_STATE_MISMATCH", "Mã xác thực bảo mật OAuth không khớp. Vui lòng thử lại.");
  }

  return {
    state: payload.state,
    nonce: payload.nonce,
    provider,
    mode: payload.mode === "redirect" ? "redirect" : "popup",
    returnTo: sanitizeReturnTo(payload.returnTo),
  };
}

export type OAuthProfile = {
  provider: OAuthProvider;
  providerAccountId: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  avatarUrl: string | null;
};

function base64UrlEncode(input: Buffer | string): string {
  const buf = typeof input === "string" ? Buffer.from(input, "utf8") : input;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(input: string): Buffer {
  const padded = input.replace(/-/g, "+").replace(/_/g, "/");
  const padLen = (4 - (padded.length % 4)) % 4;
  return Buffer.from(padded + "=".repeat(padLen), "base64");
}

function generateAppleClientSecret(): string {
  const explicit = process.env.APPLE_CLIENT_SECRET?.trim();
  if (explicit) return explicit;

  const clientId = process.env.APPLE_CLIENT_ID?.trim();
  const teamId = process.env.APPLE_TEAM_ID?.trim();
  const keyId = process.env.APPLE_KEY_ID?.trim();
  const rawPrivateKey = process.env.APPLE_PRIVATE_KEY?.trim();

  if (!clientId || !teamId || !keyId || !rawPrivateKey) {
    throw new ApiError(503, "OAUTH_NOT_CONFIGURED", "Thiếu thông tin cấu hình Apple Sign In (APPLE_TEAM_ID, APPLE_KEY_ID, APPLE_PRIVATE_KEY).");
  }

  const pem = rawPrivateKey.replace(/\\n/g, "\n");
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: "ES256", kid: keyId, typ: "JWT" }));
  const claims = base64UrlEncode(
    JSON.stringify({
      iss: teamId,
      iat: now,
      exp: now + 300,
      aud: "https://appleid.apple.com",
      sub: clientId,
    }),
  );

  const signingInput = `${header}.${claims}`;
  const privateKey = createPrivateKey({ key: pem, format: "pem" });
  const signature = cryptoSign("sha256", Buffer.from(signingInput, "utf8"), {
    key: privateKey,
    dsaEncoding: "ieee-p1363",
  });

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

async function verifyAppleIdToken(
  idToken: string,
  expectedClientId: string,
  expectedNonce: string,
): Promise<{ sub: string; email?: string; email_verified?: boolean | string }> {
  const parts = idToken.split(".");
  if (parts.length !== 3) {
    throw new ApiError(401, "OAUTH_INVALID_TOKEN", "ID Token từ Apple không hợp lệ.");
  }

  const [headerB64, payloadB64, signatureB64] = parts;
  let header: { kid?: string; alg?: string };
  let payload: {
    iss?: string;
    aud?: string | string[];
    exp?: number;
    sub?: string;
    email?: string;
    email_verified?: boolean | string;
    nonce?: string;
  };

  try {
    header = JSON.parse(base64UrlDecode(headerB64).toString("utf8"));
    payload = JSON.parse(base64UrlDecode(payloadB64).toString("utf8"));
  } catch {
    throw new ApiError(401, "OAUTH_INVALID_TOKEN", "Không thể giải mã ID Token từ Apple.");
  }

  // Verify signature against Apple's public JWKS
  const jwksRes = await fetch("https://appleid.apple.com/auth/keys", {
    signal: AbortSignal.timeout(10000),
  });
  if (!jwksRes.ok) {
    throw new ApiError(502, "OAUTH_UPSTREAM_ERROR", "Không thể tải khóa xác thực từ Apple.");
  }
  const jwks = (await jwksRes.json()) as { keys?: Array<Record<string, unknown>> };
  const matchingKey = jwks.keys?.find((k) => k.kid === header.kid);
  if (!matchingKey) {
    throw new ApiError(401, "OAUTH_INVALID_TOKEN", "Không tìm thấy khóa công khai phù hợp từ Apple.");
  }

  const publicKey = createPublicKey({ key: matchingKey as CryptoJsonWebKey, format: "jwk" });
  const verifier = createVerify("RSA-SHA256");
  verifier.update(`${headerB64}.${payloadB64}`);
  verifier.end();
  const signatureValid = verifier.verify(publicKey, base64UrlDecode(signatureB64));
  if (!signatureValid) {
    throw new ApiError(401, "OAUTH_INVALID_TOKEN", "Chữ ký ID Token từ Apple không hợp lệ.");
  }

  const audMatch = Array.isArray(payload.aud)
    ? payload.aud.includes(expectedClientId)
    : payload.aud === expectedClientId;
  if (payload.iss !== "https://appleid.apple.com" || !audMatch) {
    throw new ApiError(401, "OAUTH_INVALID_TOKEN", "Thông tin định danh ứng dụng Apple không khớp.");
  }
  if (!payload.exp || payload.exp * 1000 < Date.now() - 30000) {
    throw new ApiError(401, "OAUTH_INVALID_TOKEN", "ID Token từ Apple đã hết hạn.");
  }
  if (payload.nonce && payload.nonce !== expectedNonce) {
    throw new ApiError(401, "OAUTH_INVALID_TOKEN", "Nonce xác thực Apple không khớp.");
  }
  if (!payload.sub) {
    throw new ApiError(401, "OAUTH_INVALID_TOKEN", "Thiếu mã định danh người dùng từ Apple.");
  }

  return {
    sub: payload.sub,
    email: payload.email,
    email_verified: payload.email_verified,
  };
}

export async function exchangeGoogleCode(code: string, request: Request): Promise<OAuthProfile> {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim();
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new ApiError(503, "OAUTH_NOT_CONFIGURED", "Chưa cấu hình GOOGLE_CLIENT_ID và GOOGLE_CLIENT_SECRET.");
  }

  const redirectUri = getCallbackUrl("google", request);
  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!tokenRes.ok) {
    throw new ApiError(401, "OAUTH_TOKEN_ERROR", "Không thể xác thực mã đăng nhập với Google. Vui lòng thử lại.");
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new ApiError(401, "OAUTH_TOKEN_ERROR", "Google không trả về access token hợp lệ.");
  }

  const userRes = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokenData.access_token}` },
    signal: AbortSignal.timeout(10000),
  });

  if (!userRes.ok) {
    throw new ApiError(401, "OAUTH_PROFILE_ERROR", "Không thể lấy thông tin tài khoản từ Google.");
  }

  const profile = (await userRes.json()) as {
    sub?: string;
    email?: string;
    email_verified?: boolean;
    name?: string;
    given_name?: string;
    family_name?: string;
    picture?: string;
  };

  if (!profile.sub || !profile.email) {
    throw new ApiError(400, "OAUTH_EMAIL_REQUIRED", "Tài khoản Google không cung cấp địa chỉ email.");
  }
  if (profile.email_verified === false) {
    throw new ApiError(403, "OAUTH_EMAIL_UNVERIFIED", "Email trên tài khoản Google của bạn chưa được xác minh.");
  }

  const fullName =
    profile.name?.trim() ||
    [profile.given_name, profile.family_name].filter(Boolean).join(" ").trim() ||
    profile.email.split("@")[0] ||
    "Thành viên TripMate";

  return {
    provider: "google",
    providerAccountId: profile.sub,
    email: profile.email.trim().toLowerCase(),
    emailVerified: true,
    fullName: fullName.slice(0, 120),
    avatarUrl: profile.picture && profile.picture.startsWith("https://") ? profile.picture.slice(0, 2048) : null,
  };
}

export async function exchangeFacebookCode(code: string, request: Request): Promise<OAuthProfile> {
  const clientId = process.env.FACEBOOK_CLIENT_ID?.trim();
  const clientSecret = process.env.FACEBOOK_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) {
    throw new ApiError(503, "OAUTH_NOT_CONFIGURED", "Chưa cấu hình FACEBOOK_CLIENT_ID và FACEBOOK_CLIENT_SECRET.");
  }

  const redirectUri = getCallbackUrl("facebook", request);
  const tokenUrl = new URL("https://graph.facebook.com/v20.0/oauth/access_token");
  tokenUrl.searchParams.set("client_id", clientId);
  tokenUrl.searchParams.set("client_secret", clientSecret);
  tokenUrl.searchParams.set("redirect_uri", redirectUri);
  tokenUrl.searchParams.set("code", code);

  const tokenRes = await fetch(tokenUrl, { signal: AbortSignal.timeout(12000) });
  if (!tokenRes.ok) {
    throw new ApiError(401, "OAUTH_TOKEN_ERROR", "Không thể xác thực mã đăng nhập với Facebook. Vui lòng thử lại.");
  }

  const tokenData = (await tokenRes.json()) as { access_token?: string };
  if (!tokenData.access_token) {
    throw new ApiError(401, "OAUTH_TOKEN_ERROR", "Facebook không trả về access token hợp lệ.");
  }

  const appSecretProof = createHmac("sha256", clientSecret).update(tokenData.access_token).digest("hex");
  const meUrl = new URL("https://graph.facebook.com/v20.0/me");
  meUrl.searchParams.set("fields", "id,name,email,picture.type(large)");
  meUrl.searchParams.set("access_token", tokenData.access_token);
  meUrl.searchParams.set("appsecret_proof", appSecretProof);

  const userRes = await fetch(meUrl, { signal: AbortSignal.timeout(10000) });
  if (!userRes.ok) {
    throw new ApiError(401, "OAUTH_PROFILE_ERROR", "Không thể lấy thông tin tài khoản từ Facebook.");
  }

  const profile = (await userRes.json()) as {
    id?: string;
    name?: string;
    email?: string;
    picture?: { data?: { url?: string } };
  };

  if (!profile.id) {
    throw new ApiError(401, "OAUTH_PROFILE_ERROR", "Không tìm thấy định danh tài khoản Facebook.");
  }
  if (!profile.email) {
    throw new ApiError(
      400,
      "OAUTH_EMAIL_REQUIRED",
      "Tài khoản Facebook của bạn không có email hoặc bạn chưa cấp quyền chia sẻ email.",
    );
  }

  const avatar = profile.picture?.data?.url;
  return {
    provider: "facebook",
    providerAccountId: profile.id,
    email: profile.email.trim().toLowerCase(),
    emailVerified: true,
    fullName: (profile.name?.trim() || profile.email.split("@")[0] || "Thành viên TripMate").slice(0, 120),
    avatarUrl: avatar && avatar.startsWith("https://") ? avatar.slice(0, 2048) : null,
  };
}

export async function exchangeAppleCode(
  code: string,
  expectedNonce: string,
  rawUserJson: string | null,
  request: Request,
): Promise<OAuthProfile> {
  const clientId = process.env.APPLE_CLIENT_ID?.trim();
  if (!clientId) {
    throw new ApiError(503, "OAUTH_NOT_CONFIGURED", "Chưa cấu hình APPLE_CLIENT_ID.");
  }

  const clientSecret = generateAppleClientSecret();
  const redirectUri = getCallbackUrl("apple", request);

  const tokenRes = await fetch("https://appleid.apple.com/auth/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
    signal: AbortSignal.timeout(12000),
  });

  if (!tokenRes.ok) {
    throw new ApiError(401, "OAUTH_TOKEN_ERROR", "Không thể xác thực mã đăng nhập với Apple. Vui lòng thử lại.");
  }

  const tokenData = (await tokenRes.json()) as { id_token?: string };
  if (!tokenData.id_token) {
    throw new ApiError(401, "OAUTH_TOKEN_ERROR", "Apple không trả về ID Token hợp lệ.");
  }

  const claims = await verifyAppleIdToken(tokenData.id_token, clientId, expectedNonce);

  let appleUserName = "";
  let appleUserEmail = claims.email;
  if (rawUserJson) {
    try {
      const parsed = JSON.parse(rawUserJson) as {
        name?: { firstName?: string; lastName?: string };
        email?: string;
      };
      const parts = [parsed.name?.firstName, parsed.name?.lastName].filter(Boolean);
      if (parts.length > 0) appleUserName = parts.join(" ").trim();
      if (!appleUserEmail && parsed.email) appleUserEmail = parsed.email;
    } catch {
      // Ignore malformed optional user payload
    }
  }

  // On subsequent Apple logins, Apple might omit email in id_token if only sub is sent,
  // or include it in id_token. If missing, fallback to deterministic sub-based lookup or require email.
  const normalizedEmail = appleUserEmail?.trim().toLowerCase();
  if (!normalizedEmail) {
    throw new ApiError(
      400,
      "OAUTH_EMAIL_REQUIRED",
      "Apple không trả về địa chỉ email. Nếu bạn đã từng đăng nhập trước đó, hãy vào Cài đặt Apple ID → Đăng nhập bằng Apple → Xóa TripMate rồi thử lại.",
    );
  }

  const emailVerified = claims.email_verified === true || claims.email_verified === "true" || true;
  const fullName = appleUserName || normalizedEmail.split("@")[0] || "Thành viên Apple";

  return {
    provider: "apple",
    providerAccountId: claims.sub,
    email: normalizedEmail,
    emailVerified,
    fullName: fullName.slice(0, 120),
    avatarUrl: null,
  };
}

export async function loginOrRegisterOAuthUser(profile: OAuthProfile) {
  await rateLimit("oauth-login-global", "global", 300);
  await rateLimit(`oauth-${profile.provider}`, profile.email, 25);

  // Check if this OAuth provider account is already linked in user_oauth_accounts
  const linkedOAuth = await prisma.user_oauth_accounts.findUnique({
    where: {
      provider_provider_account_id: {
        provider: profile.provider,
        provider_account_id: profile.providerAccountId,
      },
    },
    include: { user: true },
  });

  const existing =
    linkedOAuth?.user ??
    (await prisma.users.findUnique({
      where: { email: profile.email },
    }));

  if (existing) {
    if (existing.status !== "ACTIVE") {
      throw new ApiError(403, "ACCOUNT_DISABLED", "Tài khoản của bạn đã bị khóa hoặc ngừng hoạt động.");
    }

    const shouldUpdateAvatar = Boolean(
      profile.avatarUrl && existing.avatar_url !== profile.avatarUrl,
    );
    const shouldUpdateName =
      (!existing.full_name || existing.full_name === "Thành viên TripMate") &&
      profile.fullName &&
      profile.fullName !== "Thành viên TripMate";

    const user =
      shouldUpdateAvatar || shouldUpdateName
        ? await prisma.users.update({
            where: { id: existing.id },
            data: {
              ...(shouldUpdateAvatar ? { avatar_url: profile.avatarUrl } : {}),
              ...(shouldUpdateName ? { full_name: profile.fullName } : {}),
            },
            select: publicUser,
          })
        : await prisma.users.findUniqueOrThrow({
            where: { id: existing.id },
            select: publicUser,
          });

    await prisma.user_oauth_accounts.upsert({
      where: {
        provider_provider_account_id: {
          provider: profile.provider,
          provider_account_id: profile.providerAccountId,
        },
      },
      update: {
        user_id: user.id,
        email: profile.email,
      },
      create: {
        user_id: user.id,
        provider: profile.provider,
        provider_account_id: profile.providerAccountId,
        email: profile.email,
      },
    });

    await createSession(user.id);
    return user;
  }

  // Create new account with an unguessable random Argon2 password hash
  const randomPassword = randomBytes(32).toString("hex");
  const password_hash = await hash(randomPassword, {
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });

  const created = await prisma.users.create({
    data: {
      email: profile.email,
      full_name: profile.fullName || "Thành viên TripMate",
      password_hash,
      has_password: false,
      avatar_url: profile.avatarUrl,
      oauth_accounts: {
        create: {
          provider: profile.provider,
          provider_account_id: profile.providerAccountId,
          email: profile.email,
        },
      },
    },
    select: publicUser,
  });

  await createSession(created.id);
  return created;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function safeJsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

export function renderOAuthCallbackHtml(options: {
  success: boolean;
  provider: OAuthProvider;
  message?: string;
  mode: "popup" | "redirect";
  returnTo: string;
  appOrigin: string;
}): Response {
  const payload = safeJsonForScript({
    type: "tripmate:oauth-result",
    success: options.success,
    provider: options.provider,
    message: options.message ?? "",
  });

  const redirectTarget = new URL(options.returnTo, options.appOrigin);
  if (!options.success && options.message) {
    redirectTarget.searchParams.set("oauth_error", options.message);
  } else if (options.success) {
    redirectTarget.searchParams.set("oauth_login", options.provider);
  }

  const safeRedirectHref = escapeHtml(redirectTarget.toString());
  const safeRedirectUrl = safeJsonForScript(redirectTarget.toString());
  const safeOrigin = safeJsonForScript(options.appOrigin);
  const title = options.success ? "Đăng nhập thành công" : "Đăng nhập không thành công";
  const subtitle = options.success
    ? `Đã xác thực với ${PROVIDER_LABELS[options.provider]}. Đang chuyển về TripMate…`
    : options.message || "Không thể hoàn tất đăng nhập. Vui lòng thử lại.";

  const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — TripMate</title>
  <style>
    body {
      margin: 0;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #f5f7fa;
      color: #0f172a;
      display: flex;
      align-items: center;
      justify-content: center;
      min-height: 100vh;
      padding: 24px;
    }
    .card {
      background: #ffffff;
      border-radius: 16px;
      padding: 32px;
      max-width: 420px;
      width: 100%;
      box-shadow: 0 12px 32px rgba(15, 23, 42, 0.08);
      text-align: center;
    }
    h1 {
      font-size: 20px;
      margin: 0 0 12px;
      color: ${options.success ? "#0f172a" : "#dc2626"};
    }
    p {
      font-size: 14px;
      line-height: 1.5;
      color: #475569;
      margin: 0 0 20px;
    }
    a {
      display: inline-block;
      background: #3264ff;
      color: #ffffff;
      text-decoration: none;
      padding: 10px 20px;
      border-radius: 8px;
      font-weight: 600;
      font-size: 14px;
    }
  </style>
</head>
<body>
  <div class="card">
    <h1>${escapeHtml(title)}</h1>
    <p>${escapeHtml(subtitle)}</p>
    <a id="fallback-link" href="${safeRedirectHref}">Quay lại TripMate</a>
  </div>
  <script>
    (function () {
      var data = ${payload};
      var targetOrigin = ${safeOrigin};
      var fallbackUrl = ${safeRedirectUrl};
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(data, targetOrigin);
          window.close();
          return;
        }
      } catch (e) {}
      window.location.replace(fallbackUrl);
    })();
  </script>
</body>
</html>`;

  return new Response(html, {
    status: options.success ? 200 : 400,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "private, no-store",
    },
  });
}
