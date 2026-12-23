/**
 * Double-entry rules of the wallet (architecture.md § 8): which entries every
 * money event makes. Pure; `server/wallet` writes them. Amounts are whole
 * crowns, the sign is the change of the balance.
 */

export const SELLER_ACCOUNT_KINDS = ['seller_pending', 'seller_available', 'seller_payout_reserved'] as const;
export type SellerAccountKind = (typeof SELLER_ACCOUNT_KINDS)[number];

export const PLATFORM_ACCOUNT_KINDS = ['platform_fees', 'external_stripe', 'external_bank'] as const;
export type PlatformAccountKind = (typeof PLATFORM_ACCOUNT_KINDS)[number];

/** An account by its meaning: sellers have three each, the platform has one of each kind. */
export type LedgerAccountRef =
  { kind: SellerAccountKind; ownerId: string } | { kind: PlatformAccountKind; ownerId: null };

export type LedgerLine = { account: LedgerAccountRef; amountCzk: number };

const seller = (kind: SellerAccountKind, ownerId: string): LedgerAccountRef => ({ kind, ownerId });
const platform = (kind: PlatformAccountKind): LedgerAccountRef => ({ kind, ownerId: null });

/** One string per account, for maps. */
export function accountKey({ kind, ownerId }: { kind: string; ownerId: string | null }): string {
  return `${kind}:${ownerId ?? ''}`;
}

/** The balance of a seller's account is never negative; a platform one says how much came from outside. */
export function mustStayPositive({ ownerId }: LedgerAccountRef): boolean {
  return ownerId !== null;
}

export class UnbalancedPostingError extends Error {
  override readonly name = 'UnbalancedPostingError';
}

/** Whole, non-zero amounts on at least two different accounts that sum to 0. */
export function assertBalanced(lines: readonly LedgerLine[]): void {
  const isWhole = lines.every(({ amountCzk }) => Number.isSafeInteger(amountCzk) && amountCzk !== 0);
  const accounts = new Set(lines.map(({ account }) => accountKey(account)));
  const sum = lines.reduce((total, { amountCzk }) => total + amountCzk, 0);
  if (!isWhole || lines.length < 2 || accounts.size !== lines.length || sum !== 0) {
    throw new UnbalancedPostingError('the lines of a ledger posting must be whole, distinct and sum to 0');
  }
}

/** Money of one order: the buyer paid `totalCzk`, the platform keeps `feeCzk` of it. */
export type SaleAmounts = { sellerId: string; totalCzk: number; feeCzk: number };

/** A fee of 0 makes no line. */
function feeLine(amountCzk: number): LedgerLine[] {
  return amountCzk === 0 ? [] : [{ account: platform('platform_fees'), amountCzk }];
}

export function salePaidLines({ sellerId, totalCzk, feeCzk }: SaleAmounts): LedgerLine[] {
  return [
    { account: platform('external_stripe'), amountCzk: -totalCzk },
    { account: seller('seller_pending', sellerId), amountCzk: totalCzk - feeCzk },
    ...feeLine(feeCzk),
  ];
}

export function saleReleasedLines({ sellerId, totalCzk, feeCzk }: SaleAmounts): LedgerLine[] {
  return move(sellerId, 'seller_pending', 'seller_available', totalCzk - feeCzk);
}

export function saleRefundedLines(sale: SaleAmounts): LedgerLine[] {
  return salePaidLines(sale).map(({ account, amountCzk }) => ({ account, amountCzk: -amountCzk }));
}

export function payoutRequestedLines(sellerId: string, amountCzk: number): LedgerLine[] {
  return move(sellerId, 'seller_available', 'seller_payout_reserved', amountCzk);
}

export function payoutRejectedLines(sellerId: string, amountCzk: number): LedgerLine[] {
  return move(sellerId, 'seller_payout_reserved', 'seller_available', amountCzk);
}

export function payoutPaidLines(sellerId: string, amountCzk: number): LedgerLine[] {
  return [
    { account: seller('seller_payout_reserved', sellerId), amountCzk: -amountCzk },
    { account: platform('external_bank'), amountCzk },
  ];
}

function move(ownerId: string, from: SellerAccountKind, to: SellerAccountKind, amountCzk: number) {
  return [
    { account: seller(from, ownerId), amountCzk: -amountCzk },
    { account: seller(to, ownerId), amountCzk },
  ];
}
