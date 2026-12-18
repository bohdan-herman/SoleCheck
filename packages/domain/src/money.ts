/**
 * Money is whole Czech crowns (Kč) everywhere in the database and the API
 * (architecture.md § 5). Stripe counts CZK in hellers, so the boundary to
 * Stripe multiplies by 100 and nothing else does.
 */

/** Stripe's minor units per crown (CZK is a two-decimal currency for Stripe). */
export const STRIPE_MINOR_UNITS_PER_CZK = 100;

/** Non-breaking space: Czech thousands separator and the space before «Kč» (design.md § 11.1). */
const NBSP = ' ';
/** A real minus sign (U+2212) for negative amounts (design.md § 11.1). */
const MINUS = '−';

function assertWholeCrowns(czk: number): void {
  if (!Number.isSafeInteger(czk)) throw new RangeError('amount must be a whole number of crowns');
}

/** Kč → Stripe `amount` (hellers). */
export function czkToStripeAmount(czk: number): number {
  assertWholeCrowns(czk);
  if (czk < 0) throw new RangeError('a Stripe amount cannot be negative');
  return czk * STRIPE_MINOR_UNITS_PER_CZK;
}

/** Stripe `amount` (hellers) → Kč. Our amounts are always whole crowns, so a remainder is an error. */
export function stripeAmountToCzk(amount: number): number {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError('invalid Stripe amount');
  if (amount % STRIPE_MINOR_UNITS_PER_CZK !== 0) throw new RangeError('Stripe amount is not whole crowns');
  return amount / STRIPE_MINOR_UNITS_PER_CZK;
}

function groupThousands(value: number): string {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}

/**
 * «5 890 Kč». Formatted by hand rather than with Intl so the Worker (V8 ICU)
 * and the app (Hermes) produce byte-identical strings.
 */
export function formatCzk(czk: number): string {
  assertWholeCrowns(czk);
  const sign = czk < 0 ? MINUS : '';
  return `${sign}${groupThousands(Math.abs(czk))}${NBSP}Kč`;
}

/** Balance changes in the wallet: «+5 990 Kč» / «−2 000 Kč»; zero has no sign. */
export function formatCzkChange(czk: number): string {
  return czk > 0 ? `+${formatCzk(czk)}` : formatCzk(czk);
}
