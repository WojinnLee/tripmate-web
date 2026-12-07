import { body, endpoint } from "@/lib/api/endpoint";
import { currentUser } from "@/lib/auth/session";
import { enforceAiRateLimit } from "@/lib/api/trip-handlers";
import { chatPlannerSchema } from "@/lib/validations/planner";
import { runConversationalPlanner } from "@/services/planner-chat.service";

export const POST = endpoint("public", async (request) => {
  await enforceAiRateLimit("ai-chat", request);
  const viewer = await currentUser();
  return runConversationalPlanner(
    await body(request, chatPlannerSchema),
    viewer?.id ?? null,
  );
});
