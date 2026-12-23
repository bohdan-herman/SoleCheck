/** The path the bank's page returns to; no screen of ours. */
export const STRIPE_RETURN_PATH = 'stripe-redirect';

/** Links for the Stripe SDK: ours from `returnURL`, and the one it makes itself from `urlScheme`. */
export function isStripeReturn(url: string): boolean {
  return url.includes(STRIPE_RETURN_PATH) || url.includes('safepay');
}
