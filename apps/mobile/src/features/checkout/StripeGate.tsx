import { StripeProvider, useStripe } from '@stripe/stripe-react-native';
import * as Linking from 'expo-linking';
import { useEffect, type ReactElement } from 'react';
import { readStripeKey } from '../../api/config';

/**
 * Where the bank sends the buyer back to after 3-D Secure (architecture.md
 * § 7.1): the scheme of the build, or of the project opened in Expo Go.
 */
const urlScheme = () => Linking.createURL('').replace(/\/*$/, '');

/** Hands Stripe the links that are its own; the router leaves them alone (app/+native-intent.ts). */
function ReturnFromBank() {
  const { handleURLCallback } = useStripe();
  useEffect(() => {
    const subscription = Linking.addEventListener('url', ({ url }) => {
      handleURLCallback(url).catch(() => undefined);
    });
    return () => {
      subscription.remove();
    };
  }, [handleURLCallback]);
  return null;
}

/** Stripe for the whole app; a build without a key works, except that K4 cannot take the money. */
export function StripeGate({ children }: { children: ReactElement }) {
  const publishableKey = readStripeKey();
  if (publishableKey === null) return children;
  return (
    <StripeProvider publishableKey={publishableKey} urlScheme={urlScheme()}>
      <ReturnFromBank />
      {children}
    </StripeProvider>
  );
}
