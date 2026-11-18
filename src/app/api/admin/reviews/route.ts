import { endpoint } from "@/lib/api/endpoint";
import { adminListReviews } from "@/services/engagement.service";

export const GET = endpoint("admin", async (request) => {
  const url = new URL(request.url);
  return adminListReviews({
    status: url.searchParams.get("status") ?? undefined,
    kind: url.searchParams.get("kind") ?? undefined,
    search: url.searchParams.get("search") ?? undefined,
  });
});
