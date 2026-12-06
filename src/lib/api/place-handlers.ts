import { connection } from "next/server";
import {
  getPlace,
  listPlaces,
  PLACE_SORT_VALUES,
  type PlaceKind,
  type PlaceSort,
} from "@/services/place.service";
import { InvalidInputError, parsePagination, positiveInteger } from "./pagination";
import { errorResponse, handleError, successResponse } from "./response";

const kinds: readonly string[] = ["HOTEL", "RESTAURANT", "ATTRACTION"];

export async function listHandler(request: Request, fixedKind?: PlaceKind) {
  await connection();
  try {
    const params = new URL(request.url).searchParams;
    const allowed = ["page", "limit", "search", "city", "region", "destinationId", "sort",
      ...(fixedKind ? [] : ["kind"]),
      ...(fixedKind === "HOTEL" ? ["stars"] : []),
      ...(fixedKind === "ATTRACTION" ? ["categoryId"] : []),
    ];
    for (const key of params.keys()) {
      if (!allowed.includes(key) || params.getAll(key).length !== 1) {
        throw new InvalidInputError("Tham số không được hỗ trợ hoặc bị lặp: " + key);
      }
    }
    const rawKind = params.get("kind");
    if (rawKind !== null && !kinds.includes(rawKind)) {
      throw new InvalidInputError("kind phải là HOTEL, RESTAURANT hoặc ATTRACTION");
    }
    const rawSort = params.get("sort");
    if (rawSort !== null && !(PLACE_SORT_VALUES as readonly string[]).includes(rawSort)) {
      throw new InvalidInputError(
        `sort phải là một trong: ${PLACE_SORT_VALUES.join(", ")}`,
      );
    }
    const text = (key: string) => {
      const value = params.get(key)?.trim();
      if (value && value.length > 255) throw new InvalidInputError(key + " tối đa 255 ký tự");
      return value || undefined;
    };
    const integer = (key: string, max?: number) => {
      const value = params.get(key);
      return value === null ? undefined : positiveInteger(value, key, max);
    };
    const result = await listPlaces({
      ...parsePagination(params), kind: fixedKind ?? (rawKind === null ? undefined : rawKind as PlaceKind),
      search: text("search"), city: text("city"), region: text("region"),
      destinationId: integer("destinationId"), stars: integer("stars", 5), categoryId: integer("categoryId"),
      sort: rawSort === null ? undefined : (rawSort as PlaceSort),
    });
    return successResponse(result.data, result.pagination);
  } catch (error) {
    return handleError(error);
  }
}

export async function detailHandler(params: Promise<{ id: string }>, kind?: PlaceKind) {
  await connection();
  try {
    const id = positiveInteger((await params).id, "id");
    const place = await getPlace(id, kind);
    if (!place) return errorResponse("Không tìm thấy địa điểm", "NOT_FOUND", 404);
    return successResponse(place);
  } catch (error) {
    return handleError(error);
  }
}
