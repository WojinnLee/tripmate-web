export class InvalidInputError extends Error {}

export function positiveInteger(value: string, name: string, max = 2_147_483_647) {
  if (!/^[0-9]+$/.test(value)) throw new InvalidInputError(name + " phải là số nguyên dương");
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1 || number > max) {
    throw new InvalidInputError(name + " phải nằm trong khoảng 1–" + max);
  }
  return number;
}

export function parsePagination(params: URLSearchParams) {
  const page = positiveInteger(params.get("page") ?? "1", "page");
  const limit = positiveInteger(params.get("limit") ?? "10", "limit", 100);
  const skip = (page - 1) * limit;
  if (skip > 2_147_483_647) throw new InvalidInputError("Khoảng phân trang quá lớn");
  return { page, limit, skip };
}
