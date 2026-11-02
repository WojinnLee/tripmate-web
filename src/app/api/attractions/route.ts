import { listHandler } from "@/lib/api/place-handlers";

export async function GET(request: Request) {
  return listHandler(request, "ATTRACTION");
}
