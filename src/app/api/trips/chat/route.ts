import { body, endpoint } from "@/lib/api/endpoint";
import { chatPlannerSchema } from "@/lib/validations/planner";
import { runConversationalPlanner } from "@/services/planner-chat.service";

export const POST = endpoint("public", async (request) =>
  runConversationalPlanner(await body(request, chatPlannerSchema)),
);
