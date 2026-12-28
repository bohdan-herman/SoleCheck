import type { QueryClient } from '@tanstack/react-query';

/** The balances, the payouts, the movements and the saved account of whoever is signed in. */
export const WALLET = 'wallet';

/** Money has moved, or may have. */
export function walletChanged(client: QueryClient): void {
  void client.invalidateQueries({ queryKey: [WALLET] });
}
