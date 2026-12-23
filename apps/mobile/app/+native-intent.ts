import { isStripeReturn } from '../src/features/checkout/stripe-return';

/** Links the system opens the app with. The bank's way back belongs to Stripe (StripeGate), not to the router. */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  return isStripeReturn(path) ? null : path;
}
