import { connection } from "next/server";
import { z } from "zod";
import { requireUser, requireSameOrigin, type Actor } from "@/lib/auth/session";
import { successResponse, handleError } from "./response";
import { ApiError } from "./errors";

export async function body<T extends z.ZodType>(request: Request, schema: T): Promise<z.infer<T>> {
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new ApiError(400, "INVALID_INPUT", "Yêu cầu Content-Type application/json");
  const reader = request.body?.getReader();
  if (!reader) throw new ApiError(400, "INVALID_INPUT", "Thiếu JSON body");
  const chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 65536) { await reader.cancel(); throw new ApiError(400, "INVALID_INPUT", "Body tối đa 64 KiB"); }
    chunks.push(value);
  }
  let parsed: unknown;
  try { parsed = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new ApiError(400, "INVALID_INPUT", "JSON không hợp lệ"); }
  return schema.parse(parsed);
}
type Context = { params: Promise<Record<string, string>> };
export function endpoint(
  access: "public" | "user" | "admin",
  action: (request: Request, params: Record<string, string>, actor: Actor) => Promise<unknown>,
  status = 200,
) {
  return async (request: Request, context?: Context) => {
    await connection();
    try {
      if (!["GET", "HEAD", "OPTIONS"].includes(request.method)) requireSameOrigin(request);
      const actor = access === "public" ? null : await requireUser(access === "admin");
      // Public handlers must never use actor. Keeping the common callback typed
      // avoids optional identities throughout authenticated services.
      const result = await action(request, context ? await context.params : {}, actor!);
      const response = result instanceof Response ? result : successResponse(result, undefined, status);
      response.headers.set("Cache-Control", "private, no-store");
      response.headers.set("Vary", "Cookie, Origin");
      return response;
    } catch (error) {
      const response = handleError(error);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    }
  };
}
