import { connection } from "next/server";
import { ApiError } from "@/lib/api/errors";
import { messageOf } from "@/lib/client-api";
import {
  exchangeAppleCode,
  exchangeFacebookCode,
  exchangeGoogleCode,
  getAppOrigin,
  isOAuthProvider,
  loginOrRegisterOAuthUser,
  PROVIDER_LABELS,
  renderOAuthCallbackHtml,
  verifyOAuthState,
  type OAuthProvider,
} from "@/lib/auth/oauth";

type Context = { params: Promise<{ provider: string }> };

async function handleOAuthCallback(
  request: Request,
  providerParam: string,
  params: {
    code: string | null;
    state: string | null;
    error: string | null;
    errorDescription: string | null;
    userJson: string | null;
  },
) {
  const appOrigin = getAppOrigin(request);

  if (!isOAuthProvider(providerParam)) {
    return new Response("Nhà cung cấp OAuth không hợp lệ.", { status: 404 });
  }
  const provider: OAuthProvider = providerParam;

  let mode: "popup" | "redirect" = "popup";
  let returnTo = "/";
  let nonce = "";

  try {
    if (params.state) {
      const verified = await verifyOAuthState(provider, params.state);
      mode = verified.mode;
      returnTo = verified.returnTo;
      nonce = verified.nonce;
    } else if (!params.error) {
      throw new ApiError(400, "OAUTH_INVALID_STATE", "Thiếu thông tin xác thực trạng thái OAuth (state).");
    }

    if (params.error) {
      const cancelled =
        params.error === "access_denied" ||
        params.error === "user_cancelled_authorize" ||
        params.error === "user_cancelled_login";
      const cleanErrorDescription = params.errorDescription?.trim().slice(0, 200);
      const msg = cancelled
        ? `Bạn đã hủy đăng nhập bằng ${PROVIDER_LABELS[provider]}.`
        : cleanErrorDescription || `Đăng nhập bằng ${PROVIDER_LABELS[provider]} không thành công (${params.error}).`;
      return renderOAuthCallbackHtml({
        success: false,
        provider,
        message: msg,
        mode,
        returnTo,
        appOrigin,
      });
    }

    if (!params.code) {
      throw new ApiError(400, "OAUTH_MISSING_CODE", "Không nhận được mã ủy quyền (code) từ nhà cung cấp.");
    }

    const profile =
      provider === "google"
        ? await exchangeGoogleCode(params.code, request)
        : provider === "facebook"
          ? await exchangeFacebookCode(params.code, request)
          : await exchangeAppleCode(params.code, nonce, params.userJson, request);

    await loginOrRegisterOAuthUser(profile);

    return renderOAuthCallbackHtml({
      success: true,
      provider,
      mode,
      returnTo,
      appOrigin,
    });
  } catch (error) {
    return renderOAuthCallbackHtml({
      success: false,
      provider,
      message: messageOf(error),
      mode,
      returnTo,
      appOrigin,
    });
  }
}

export async function GET(request: Request, context: Context) {
  await connection();
  const { provider } = await context.params;
  const url = new URL(request.url);
  return handleOAuthCallback(request, provider, {
    code: url.searchParams.get("code"),
    state: url.searchParams.get("state"),
    error: url.searchParams.get("error"),
    errorDescription: url.searchParams.get("error_description"),
    userJson: url.searchParams.get("user"),
  });
}

// Apple Sign In uses response_mode=form_post when requesting name & email scopes
export async function POST(request: Request, context: Context) {
  await connection();
  const { provider } = await context.params;
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return new Response("Dữ liệu biểu mẫu OAuth không hợp lệ.", { status: 400 });
  }

  const getStr = (key: string) => {
    const val = formData.get(key);
    return typeof val === "string" ? val : null;
  };

  return handleOAuthCallback(request, provider, {
    code: getStr("code"),
    state: getStr("state"),
    error: getStr("error"),
    errorDescription: getStr("error_description"),
    userJson: getStr("user"),
  });
}
