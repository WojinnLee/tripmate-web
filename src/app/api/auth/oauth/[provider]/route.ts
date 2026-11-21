import { connection } from "next/server";
import { messageOf } from "@/lib/client-api";
import {
  createOAuthAuthorizationRedirect,
  getAppOrigin,
  isOAuthProvider,
  renderOAuthCallbackHtml,
} from "@/lib/auth/oauth";

type Context = { params: Promise<{ provider: string }> };

export async function GET(request: Request, context: Context) {
  await connection();
  const { provider } = await context.params;
  const appOrigin = getAppOrigin(request);

  if (!isOAuthProvider(provider)) {
    return new Response("Nhà cung cấp OAuth không hợp lệ.", { status: 404 });
  }

  const reqUrl = new URL(request.url);
  const mode = reqUrl.searchParams.get("mode") === "redirect" ? "redirect" : "popup";
  const returnTo = reqUrl.searchParams.get("returnTo") || "/";

  try {
    const redirectUrl = await createOAuthAuthorizationRedirect(provider, request);
    return new Response(null, {
      status: 302,
      headers: {
        Location: redirectUrl,
        "Cache-Control": "private, no-store",
      },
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
