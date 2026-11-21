import { endpoint } from "@/lib/api/endpoint";
import { getOAuthProvidersStatus } from "@/lib/auth/oauth";

export const GET = endpoint("public", async () => {
  return getOAuthProvidersStatus();
});
