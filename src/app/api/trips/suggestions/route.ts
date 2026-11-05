import { endpoint, body } from "@/lib/api/endpoint";
import { suggestionSchema } from "@/lib/validations/planner";
import { plannerDestinations, suggestTrip } from "@/services/planner.service";
export const GET = endpoint("public", async () => plannerDestinations());
export const POST = endpoint("public", async (request) =>
  suggestTrip(await body(request, suggestionSchema)),
);
