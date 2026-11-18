import { pathId } from "@/lib/api/business-handlers";
import { body, endpoint } from "@/lib/api/endpoint";
import { reviewUpsertSchema } from "@/lib/validations/engagement";
import {
  deletePlaceReview,
  getPlaceEngagement,
  upsertPlaceReview,
} from "@/services/engagement.service";

export const GET = endpoint("public", async (_r, params) =>
  getPlaceEngagement(pathId(params)),
);

export const POST = endpoint(
  "user",
  async (request, params, actor) =>
    upsertPlaceReview(actor, pathId(params), await body(request, reviewUpsertSchema)),
  201,
);

export const DELETE = endpoint("user", async (_r, params, actor) =>
  deletePlaceReview(actor, pathId(params)),
);
