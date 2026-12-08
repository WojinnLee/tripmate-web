export const MEMBER_DISCOUNT_PERCENT = 5;

export function decimalToCents(raw: string): bigint {
  const trimmed = raw.trim();
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return BigInt(0);
  const whole = BigInt(match[1]);
  const fracRaw = (match[2] ?? "").padEnd(2, "0").slice(0, 2);
  return whole * BigInt(100) + BigInt(fracRaw);
}

export function centsToDecimalString(cents: bigint): string {
  const safe = cents < BigInt(0) ? BigInt(0) : cents;
  const outWhole = safe / BigInt(100);
  const outFrac = (safe % BigInt(100)).toString().padStart(2, "0");
  return `${outWhole}.${outFrac}`;
}

/**
 * Exact BigInt-based 5% discount rounded half-up to 2 decimal places,
 * matching MySQL/Prisma DECIMAL(12, 2) calculations across server and client.
 */
export function applyMemberDiscountDecimalString(
  raw: string,
  isMember: boolean,
): string {
  const trimmed = raw.trim();
  if (!isMember) return trimmed;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(trimmed);
  if (!match) return trimmed;
  const cents = decimalToCents(trimmed);
  const discountedCents = (cents * BigInt(95) + BigInt(50)) / BigInt(100);
  return centsToDecimalString(discountedCents);
}

export function applyMemberDiscountNumber(
  amount: number,
  isMember: boolean,
): number {
  if (!isMember || amount <= 0) return amount;
  return Math.round(amount * 0.95);
}
