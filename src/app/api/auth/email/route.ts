import { z } from "zod";
import { endpoint, body } from "@/lib/api/endpoint";
import { email } from "@/lib/validations/business";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/auth/session";

export const POST = endpoint("public", async (request) => {
  const input = await body(request, z.strictObject({ email }));
  await rateLimit("email-discovery-global", "global", 300);
  await rateLimit("email-discovery", input.email, 20);
  const user = await prisma.users.findUnique({
    where: { email: input.email },
    select: { id: true },
  });
  return { exists: !!user };
});
