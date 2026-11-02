export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}
export function requireFound<T>(value: T | null | undefined, message = "Không tìm thấy dữ liệu"): T {
  if (value === null || value === undefined) throw new ApiError(404, "NOT_FOUND", message);
  return value;
}
export function conflict(message: string): never { throw new ApiError(409, "CONFLICT", message); }
