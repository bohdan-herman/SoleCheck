import { jest } from '@jest/globals';
import type { ReactNode } from 'react';

// Stripe is native: under Jest its sheet answers what a test tells it to.
type Failure = { code: string; message: string };
type Answer = { error?: Failure };

export enum PaymentSheetError {
  Failed = 'Failed',
  Canceled = 'Canceled',
  Timeout = 'Timeout',
}
export const PaymentSheet = { LinkDisplay: { AUTOMATIC: 'automatic', NEVER: 'never' } } as const;

export const initPaymentSheet = jest.fn<(params: object) => Promise<Answer>>();
export const presentPaymentSheet = jest.fn<() => Promise<Answer>>();
export const handleURLCallback = jest.fn<(url: string) => Promise<boolean>>();

/** The sheet works and the card is accepted. */
export function resetStripe(): void {
  initPaymentSheet.mockReset().mockResolvedValue({});
  presentPaymentSheet.mockReset().mockResolvedValue({});
  handleURLCallback.mockReset().mockResolvedValue(true);
}

const stripe = { initPaymentSheet, presentPaymentSheet, handleURLCallback };
export const useStripe = () => stripe;
export const StripeProvider = ({ children }: { children: ReactNode }) => children;
