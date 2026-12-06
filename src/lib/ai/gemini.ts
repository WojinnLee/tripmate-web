import type { z } from "zod";

export const DEFAULT_GEMINI_MODEL = "gemini-3.1-flash-lite";
export const DEFAULT_GEMINI_FALLBACK_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
] as const;
export const GEMINI_MAX_RESPONSE_BYTES = 262_144;
export const DEFAULT_GEMINI_BASE_URL =
  "https://generativelanguage.googleapis.com/v1beta";

export type GeminiFailureReason =
  | "NO_API_KEY"
  | "AUTH_ERROR"
  | "QUOTA_EXCEEDED"
  | "TIMEOUT"
  | "PROVIDER_ERROR"
  | "EMPTY_RESPONSE"
  | "RESPONSE_TOO_LARGE"
  | "INVALID_JSON"
  | "SCHEMA_INVALID"
  | "NETWORK_ERROR";

export type GeminiJsonResult<T> =
  | { ok: true; data: T; model: string }
  | {
    ok: false;
    reason: GeminiFailureReason;
    model: string;
    status?: number;
  };

export type GeminiConfig = {
  apiKey: string;
  model: string;
  timeoutMs: number;
  baseUrl: string;
  isLocalTestEndpoint: boolean;
};

const MODEL_NAME_REGEX = /^[a-zA-Z0-9._-]{1,80}$/;

export function fallbackMessageForReason(reason: GeminiFailureReason): string {
  switch (reason) {
    case "NO_API_KEY":
      return "Chưa cấu hình khóa Gemini AI trên máy chủ; hệ thống đang dùng TripMate AI Engine (Fallback).";
    case "AUTH_ERROR":
      return "Khóa Gemini AI không hợp lệ hoặc chưa được cấp quyền; hệ thống đã chuyển sang TripMate AI Engine (Fallback).";
    case "QUOTA_EXCEEDED":
      return "Gemini API tạm vượt hạn mức yêu cầu (quota/rate limit); hệ thống đã chuyển sang TripMate AI Engine (Fallback).";
    case "TIMEOUT":
      return "Gemini API phản hồi quá thời gian chờ; hệ thống đã chuyển sang TripMate AI Engine (Fallback).";
    case "PROVIDER_ERROR":
    case "NETWORK_ERROR":
      return "Không thể kết nối máy chủ Gemini API; hệ thống đã chuyển sang TripMate AI Engine (Fallback).";
    case "EMPTY_RESPONSE":
    case "RESPONSE_TOO_LARGE":
    case "INVALID_JSON":
    case "SCHEMA_INVALID":
      return "Phản hồi từ Gemini chưa đạt chuẩn dữ liệu lịch trình; hệ thống đã chuyển sang TripMate AI Engine (Fallback).";
  }
}

export function getGeminiConfig(defaultTimeoutMs = 18_000): GeminiConfig {
  const apiKey = process.env.GEMINI_API_KEY?.trim() ?? "";
  const rawModel = process.env.GEMINI_MODEL?.trim() ?? "";
  const model = MODEL_NAME_REGEX.test(rawModel)
    ? rawModel
    : DEFAULT_GEMINI_MODEL;

  const rawTimeout = Number(process.env.GEMINI_TIMEOUT_MS);
  const timeoutMs =
    Number.isFinite(rawTimeout) && rawTimeout >= 1_000 && rawTimeout <= 45_000
      ? Math.round(rawTimeout)
      : defaultTimeoutMs;

  let baseUrl = DEFAULT_GEMINI_BASE_URL;
  let isLocalTestEndpoint = false;
  const rawBaseUrl = process.env.GEMINI_API_BASE_URL?.trim();
  if (
    rawBaseUrl &&
    process.env.ALLOW_LOCAL_GEMINI_TEST_ENDPOINT === "true"
  ) {
    try {
      const parsed = new URL(rawBaseUrl);
      if (
        parsed.protocol === "http:" &&
        (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
      ) {
        baseUrl = parsed.origin + parsed.pathname.replace(/\/+$/, "");
        isLocalTestEndpoint = true;
      }
    } catch {
      baseUrl = DEFAULT_GEMINI_BASE_URL;
      isLocalTestEndpoint = false;
    }
  }

  return { apiKey, model, timeoutMs, baseUrl, isLocalTestEndpoint };
}

export function extractJsonText(raw: string): string {
  let cleaned = raw.replace(/^\uFEFF/, "").trim();
  const fenced = cleaned.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fenced) {
    cleaned = fenced[1].trim();
  }
  return cleaned;
}

async function readTextWithLimit(
  res: Response,
  maxBytes: number,
): Promise<string | null> {
  const reader = res.body?.getReader();
  if (!reader) {
    const text = await res.text();
    return Buffer.byteLength(text, "utf8") <= maxBytes ? text : null;
  }

  const chunks: Uint8Array[] = [];
  let total = 0;
  for (; ;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

function logFallback(reason: GeminiFailureReason, model: string, status?: number) {
  if (reason === "NO_API_KEY") return;
  const statusPart = status !== undefined ? ` status=${status}` : "";
  console.warn(
    `[TripMate AI] Gemini fallback triggered: reason=${reason} model=${model}${statusPart}`,
  );
}

async function attemptGeminiModel<T>(options: {
  baseUrl: string;
  apiKey: string;
  model: string;
  timeoutMs: number;
  isLocalTestEndpoint: boolean;
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  responseSchema?: Record<string, unknown>;
  temperature: number;
  maxOutputTokens?: number;
}): Promise<GeminiJsonResult<T>> {
  const endpoint = `${options.baseUrl}/models/${encodeURIComponent(options.model)}:generateContent`;
  const generationConfig: Record<string, unknown> = {
    temperature: options.temperature,
    responseMimeType: "application/json",
  };
  if (!options.isLocalTestEndpoint && /^gemini-3/i.test(options.model)) {
    generationConfig.thinkingConfig = { thinkingLevel: "LOW" };
  }
  if (options.responseSchema) {
    generationConfig.responseSchema = options.responseSchema;
  }
  if (options.maxOutputTokens) {
    generationConfig.maxOutputTokens = options.maxOutputTokens;
  }

  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": options.apiKey,
      },
      signal: AbortSignal.timeout(options.timeoutMs),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: options.systemPrompt }] },
        contents: [{ role: "user", parts: [{ text: options.userPrompt }] }],
        generationConfig,
      }),
    });

    if (!res.ok) {
      let reason: GeminiFailureReason = "PROVIDER_ERROR";
      if (res.status === 401 || res.status === 403) {
        reason = "AUTH_ERROR";
      } else if (res.status === 429) {
        reason = "QUOTA_EXCEEDED";
      } else if (res.status === 400) {
        const errText = (await readTextWithLimit(res, 16_384)) ?? "";
        reason = /api[_\s]?key/i.test(errText) ? "AUTH_ERROR" : "PROVIDER_ERROR";
      }
      return { ok: false, reason, model: options.model, status: res.status };
    }

    const bodyText = await readTextWithLimit(res, GEMINI_MAX_RESPONSE_BYTES);
    if (bodyText === null) {
      return { ok: false, reason: "RESPONSE_TOO_LARGE", model: options.model };
    }

    let envelope: {
      candidates?: {
        content?: { parts?: { text?: string }[] };
      }[];
    };
    try {
      envelope = JSON.parse(bodyText);
    } catch {
      return { ok: false, reason: "INVALID_JSON", model: options.model };
    }

    const parts = envelope.candidates?.[0]?.content?.parts;
    const rawText = Array.isArray(parts)
      ? parts
        .map((p) => (typeof p?.text === "string" ? p.text : ""))
        .join("")
        .trim()
      : "";
    if (!rawText) {
      return { ok: false, reason: "EMPTY_RESPONSE", model: options.model };
    }

    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(extractJsonText(rawText));
    } catch {
      return { ok: false, reason: "INVALID_JSON", model: options.model };
    }

    const validated = options.schema.safeParse(parsedJson);
    if (!validated.success) {
      return { ok: false, reason: "SCHEMA_INVALID", model: options.model };
    }

    return { ok: true, data: validated.data, model: options.model };
  } catch (error) {
    const reason: GeminiFailureReason =
      error instanceof Error &&
        (error.name === "TimeoutError" || error.name === "AbortError")
        ? "TIMEOUT"
        : "NETWORK_ERROR";
    return { ok: false, reason, model: options.model };
  }
}

export async function requestGeminiJson<T>(options: {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T>;
  responseSchema?: Record<string, unknown>;
  temperature?: number;
  timeoutMs?: number;
  maxOutputTokens?: number;
}): Promise<GeminiJsonResult<T>> {
  const config = getGeminiConfig(options.timeoutMs ?? 15_000);
  if (!config.apiKey) {
    return { ok: false, reason: "NO_API_KEY", model: config.model };
  }

  // Keep server deadline under the 20s client fetch timeout in client-api.ts
  const deadline = config.isLocalTestEndpoint
    ? Date.now() + config.timeoutMs + 1_000
    : Date.now() + Math.min(Math.max(config.timeoutMs, 15_000), 18_000);
  const candidates = config.isLocalTestEndpoint
    ? [config.model]
    : [
      config.model,
      ...DEFAULT_GEMINI_FALLBACK_MODELS.filter((m) => m !== config.model),
    ].slice(0, 3);

  let lastResult: GeminiJsonResult<T> | null = null;
  for (let i = 0; i < candidates.length; i++) {
    const modelName = candidates[i];
    const remainingMs = config.isLocalTestEndpoint
      ? config.timeoutMs
      : deadline - Date.now();
    if (remainingMs < 1_000) break;

    const attemptTimeoutMs = config.isLocalTestEndpoint
      ? config.timeoutMs
      : Math.min(config.timeoutMs, remainingMs);

    const res = await attemptGeminiModel({
      baseUrl: config.baseUrl,
      apiKey: config.apiKey,
      model: modelName,
      timeoutMs: attemptTimeoutMs,
      isLocalTestEndpoint: config.isLocalTestEndpoint,
      systemPrompt: options.systemPrompt,
      userPrompt: options.userPrompt,
      schema: options.schema,
      responseSchema: options.responseSchema,
      temperature: options.temperature ?? 0.4,
      maxOutputTokens: options.maxOutputTokens,
    });

    if (res.ok) return res;
    lastResult = res;

    const retryableStatus = res.status === 404 || res.status === 503;
    if (config.isLocalTestEndpoint || !retryableStatus) {
      break;
    }
  }

  const finalResult = lastResult ?? {
    ok: false as const,
    reason: "TIMEOUT" as const,
    model: config.model,
  };
  logFallback(finalResult.reason, finalResult.model, finalResult.status);
  return finalResult;
}
