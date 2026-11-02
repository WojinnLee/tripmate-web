import { detailHandler } from "@/lib/api/place-handlers";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return detailHandler(context.params, "ATTRACTION");
}
