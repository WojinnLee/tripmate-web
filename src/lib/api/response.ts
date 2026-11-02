import { NextResponse } from "next/server";
import { InvalidInputError } from "./pagination";
import { ApiError } from "./errors";
import { ZodError } from "zod";
import { Prisma } from "@/generated/prisma/client";

export function successResponse(data: unknown, pagination?: {
  page: number; limit: number; total: number; totalPages: number;
}, status = 200) {
  // Decimal.toJSON preserves precision as a string; Date uses ISO 8601.
  // BigInt becomes a string without loss of precision; null is preserved.
  const json: unknown = JSON.parse(JSON.stringify(
    { success: true, message: "Success", data, ...(pagination ? { pagination } : {}) },
    (_key, value: unknown) => typeof value === "bigint" ? value.toString() : value,
  ));
  return NextResponse.json(json, { status });
}

export function errorResponse(message: string, code: string, status: number) {
  return NextResponse.json({ success: false, message, error: { code } }, { status });
}

export function handleError(error: unknown) {
  if (error instanceof ApiError) return errorResponse(error.message, error.code, error.status);
  if (error instanceof ZodError) return errorResponse("Dữ liệu không hợp lệ: " + error.issues.map(i => i.path.join(".") + " " + i.message).join("; ").slice(0, 500), "INVALID_INPUT", 400);
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2002") return errorResponse("Dữ liệu đã tồn tại hoặc yêu cầu bị lặp", "CONFLICT", 409);
    if (error.code === "P2003" || error.code === "P2004") return errorResponse("Quan hệ dữ liệu không hợp lệ hoặc đang được sử dụng", "CONFLICT", 409);
    if (error.code === "P2025") return errorResponse("Không tìm thấy dữ liệu", "NOT_FOUND", 404);
    if (error.code === "P2034") return errorResponse("Xung đột đồng thời, vui lòng thử lại", "CONFLICT", 409);
  }
  if (error instanceof InvalidInputError) return errorResponse(error.message, "INVALID_INPUT", 400);
  // Driver errors can contain connection details: never log the raw error.
  console.error("TripMate API: không thể hoàn tất truy vấn dữ liệu.");
  return errorResponse("Không thể lấy dữ liệu. Vui lòng thử lại sau.", "INTERNAL_ERROR", 500);
}
