import { body, endpoint } from "@/lib/api/endpoint";
import { ApiError } from "@/lib/api/errors";
import { adminReviewPatchSchema } from "@/lib/validations/engagement";
import { adminModerateReview } from "@/services/engagement.service";

function reviewIdParam(params: Record<string, string>): string {
  const id = (params.id ?? "").trim();
  if (!id || id.length > 100) {
    throw new ApiError(400, "INVALID_INPUT", "Mã đánh giá không hợp lệ");
  }
  return id;
}

export const PATCH = endpoint("admin", async (request, params) => {
  const input = await body(request, adminReviewPatchSchema);
  return adminModerateReview(reviewIdParam(params), { status: input.status });
});

export const DELETE = endpoint("admin", async (_request, params) =>
  adminModerateReview(reviewIdParam(params), { remove: true }),
);
