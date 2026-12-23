import type { CheckoutSession } from '@solecheck/contracts';
import { PaymentSheet, PaymentSheetError, useStripe } from '@stripe/stripe-react-native';
import * as Linking from 'expo-linking';
import { useCallback } from 'react';
import { useUiTheme } from '../../ui/theme';
import { STRIPE_RETURN_PATH } from './stripe-return';

/** `closed`: the buyer has changed their mind. A declined card is shown, and tried again, in the sheet itself. */
export type SheetOutcome = 'paid' | 'closed' | 'failed';

/** Stripe's sheet with the card (design.md § 6.5): the app never sees the number. */
export function usePaymentSheet(): (stripe: CheckoutSession['stripe']) => Promise<SheetOutcome> {
  const { initPaymentSheet, presentPaymentSheet } = useStripe();
  const { scheme, colors } = useUiTheme();
  return useCallback(
    async ({ paymentIntentClientSecret, merchantDisplayName }) => {
      const prepared = await initPaymentSheet({
        paymentIntentClientSecret,
        merchantDisplayName,
        returnURL: Linking.createURL(STRIPE_RETURN_PATH),
        // Only a card (decisions.md): no Link, and no wallet is passed.
        link: { display: PaymentSheet.LinkDisplay.NEVER },
        style: scheme === 'dark' ? 'alwaysDark' : 'alwaysLight',
        appearance: { colors: { primary: colors.action.primary } },
      });
      if (prepared.error) return 'failed';
      const { error } = await presentPaymentSheet();
      if (!error) return 'paid';
      return error.code === PaymentSheetError.Canceled ? 'closed' : 'failed';
    },
    [initPaymentSheet, presentPaymentSheet, scheme, colors],
  );
}
