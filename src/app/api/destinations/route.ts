import { z } from "zod";
import { endpoint } from "@/lib/api/endpoint";
import { queryObject } from "@/lib/validations/business";
import { prisma } from "@/lib/prisma";
const query = z.strictObject({
  service: z.enum(["hotels", "restaurants", "attractions"]),
});
const kinds = {
  hotels: "HOTEL",
  restaurants: "RESTAURANT",
  attractions: "ATTRACTION",
} as const;
export const GET = endpoint("public", async (request) => {
  const { service } = query.parse(queryObject(request));
  return prisma.destinations.findMany({
    where: { places: { some: { kind: kinds[service] } } },
    select: { id: true, name: true },
    orderBy: [{ name: "asc" }, { id: "asc" }],
    take: 100,
  });
});
