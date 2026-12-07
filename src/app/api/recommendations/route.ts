import { ApiError } from "@/lib/api/errors";
import { endpoint } from "@/lib/api/endpoint";
import { positiveInteger } from "@/lib/api/pagination";
import { currentUser } from "@/lib/auth/session";
import { getPersonalizedRecommendations } from "@/services/personalization.service";
import type { PlaceKind } from "@/services/place.service";

const VALID_KINDS: readonly string[] = ["HOTEL", "RESTAURANT", "ATTRACTION"];

export const GET = endpoint("public", async (request) => {
  const params = new URL(request.url).searchParams;
  const allowed = ["limit", "kind", "destinationId"];
  for (const key of params.keys()) {
    if (!allowed.includes(key) || params.getAll(key).length !== 1) {
      throw new ApiError(400, "INVALID_INPUT", `Tham số không được hỗ trợ: ${key}`);
    }
  }

  const rawLimit = params.get("limit");
  const limit = rawLimit !== null ? positiveInteger(rawLimit, "limit", 12) : 6;

  const rawKind = params.get("kind");
  if (rawKind !== null && !VALID_KINDS.includes(rawKind)) {
    throw new ApiError(
      400,
      "INVALID_INPUT",
      "kind phải là HOTEL, RESTAURANT hoặc ATTRACTION",
    );
  }

  const rawDestinationId = params.get("destinationId");
  const destinationId =
    rawDestinationId !== null
      ? positiveInteger(rawDestinationId, "destinationId")
      : undefined;

  const viewer = await currentUser();
  return getPersonalizedRecommendations(viewer?.id ?? null, {
    limit,
    kind: rawKind ? (rawKind as PlaceKind) : undefined,
    destinationId,
  });
});
