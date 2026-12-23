import { CheckoutQuote, type QuoteInput } from '@solecheck/contracts';
import { requestJson } from './client';

/** From the cart to a payment (docs/api.yaml: checkout, payments). A guest has a cart too. */
export function fetchQuote(token: string | null, listingIds: string[]): Promise<CheckoutQuote> {
  const body: QuoteInput = { listingIds };
  return requestJson('/checkout/quote', CheckoutQuote, { method: 'POST', token, body });
}
