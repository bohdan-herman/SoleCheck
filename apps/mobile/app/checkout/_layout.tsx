import { Redirect, Stack } from 'expo-router';
import { useEffect } from 'react';
import { useSession } from '../../src/auth/session';
import { useCheckout } from '../../src/state/checkout';
import { useColors } from '../../src/ui/theme';

/** K2–K5: one stack over the tabs (design.md § 3.1). Whatever was filled in is forgotten when it closes. */
export default function CheckoutLayout() {
  const colors = useColors();
  const { state } = useSession();
  const isReserved = useCheckout((checkout) => checkout.reservation !== null);
  useEffect(
    () => () => {
      useCheckout.getState().reset();
    },
    [],
  );
  if (state.status === 'loading') return null;
  // The gates are on K1; this is for a link straight in here.
  if (state.status === 'signedOut') return <Redirect href="/cart" />;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg.canvas } }}>
      <Stack.Screen name="delivery" />
      <Stack.Screen name="pickup-point" options={{ presentation: 'fullScreenModal' }} />
      <Stack.Screen name="payment" options={{ gestureEnabled: !isReserved }} />
      <Stack.Screen name="result" options={{ gestureEnabled: false }} />
    </Stack>
  );
}
