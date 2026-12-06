export const MAX_RATING_STARS = 5;

/** Clamp any numeric or string rating to the [0, 5] star scale. */
export function clampRatingToFive(value: number | string | null | undefined): number | null {
  if (value == null || value === "") return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.min(MAX_RATING_STARS, num);
}
