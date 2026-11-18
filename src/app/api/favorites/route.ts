import { body, endpoint } from "@/lib/api/endpoint";
import { favoriteToggleSchema } from "@/lib/validations/engagement";
import { listUserFavorites, toggleUserFavorite } from "@/services/engagement.service";

export const GET = endpoint("user", async (_r, _p, actor) => listUserFavorites(actor));

export const POST = endpoint("user", async (request, _p, actor) => {
  const input = await body(request, favoriteToggleSchema);
  return toggleUserFavorite(actor, input.placeId, input.favorite);
});
