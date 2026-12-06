import { body, endpoint } from "@/lib/api/endpoint";
import { enforceAiRateLimit } from "@/lib/api/trip-handlers";
import { chatPlannerSchema } from "@/lib/validations/planner";
import { runConversationalPlanner } from "@/services/planner-chat.service";

export const POST = endpoint("public", async (request) => {
  await enforceAiRateLimit("ai-chat", request);
  return runConversationalPlanner(await body(request, chatPlannerSchema));
});
