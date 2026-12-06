import { endpoint, body } from "@/lib/api/endpoint";
import { enforceAiRateLimit } from "@/lib/api/trip-handlers";
import { suggestionSchema } from "@/lib/validations/planner";
import { plannerDestinations, suggestTrip } from "@/services/planner.service";
export const GET = endpoint("public", async () => plannerDestinations());
export const POST = endpoint("public", async (request) => {
  const userId = await enforceAiRateLimit("ai-suggestions", request);
  return suggestTrip(await body(request, suggestionSchema), userId);
});
