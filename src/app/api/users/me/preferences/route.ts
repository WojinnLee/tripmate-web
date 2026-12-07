import { body, endpoint } from "@/lib/api/endpoint";
import { travelPreferencesSchema } from "@/lib/validations/personalization";
import {
  getUserTravelPreferences,
  upsertUserTravelPreferences,
} from "@/services/personalization.service";

export const GET = endpoint("user", async (_request, _params, actor) =>
  getUserTravelPreferences(actor.id),
);

export const PATCH = endpoint("user", async (request, _params, actor) => {
  const input = await body(request, travelPreferencesSchema);
  return upsertUserTravelPreferences(actor.id, input);
});
