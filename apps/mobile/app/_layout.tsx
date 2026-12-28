import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryProvider } from '../src/api/query';
import { SessionEndNotice } from '../src/auth/SessionEndNotice';
import { SessionProvider } from '../src/auth/session';
import { StripeGate } from '../src/features/checkout/StripeGate';
import { PushNotifications } from '../src/push/PushNotifications';
import { RealtimeConnection } from '../src/realtime/RealtimeConnection';
import { useCheckout } from '../src/state/checkout';
import { usePreferencesLoaded } from '../src/state/preferences';
import { FONT_ASSETS } from '../src/ui/fonts';
import { UiThemeProvider, useUiTheme } from '../src/ui/theme';
import { ToastProvider } from '../src/ui/Toast';

function Navigator() {
  const { colors } = useUiTheme();
  /** A swipe must not carry the buyer away from a payment that is on its way. */
  const isPaying = useCheckout(({ reservation, result }) => reservation !== null || result !== null);
  /** A native sheet (design.md § 8.9); detents are parts of the screen's height. */
  const sheet = (sheetAllowedDetents: number[]) =>
    ({
      presentation: 'formSheet',
      sheetAllowedDetents,
      sheetGrabberVisible: true,
      contentStyle: { backgroundColor: colors.bg.raised },
    }) as const;
  return (
    <>
      <StatusBar style={colors.statusBar} />
      <SessionEndNotice />
      <PushNotifications />
      <RealtimeConnection />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg.canvas } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="auth" options={{ presentation: 'modal' }} />
        <Stack.Screen name="login-required" options={sheet([0.6, 1])} />
        <Stack.Screen name="verify-required" options={sheet([0.6, 1])} />
        <Stack.Screen name="filter" options={sheet([1])} />
        <Stack.Screen name="sort" options={sheet([0.5])} />
        <Stack.Screen name="saved-filters" options={sheet([0.5, 1])} />
        <Stack.Screen name="listing/[id]" />
        <Stack.Screen name="listing/[id]/photos" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="listing/[id]/edit" options={sheet([0.7, 1])} />
        <Stack.Screen
          name="sell"
          options={{ presentation: Platform.OS === 'ios' ? 'fullScreenModal' : 'card' }}
        />
        <Stack.Screen name="checkout" options={{ gestureEnabled: !isPaying }} />
        <Stack.Screen name="chat/[conversationId]" />
        <Stack.Screen name="chat/new" />
        <Stack.Screen name="chat/photo" options={{ presentation: 'fullScreenModal' }} />
        <Stack.Screen name="chat/report" options={sheet([0.8, 1])} />
        <Stack.Screen name="account/sales/[id]/ship" options={sheet([0.5, 1])} />
        <Stack.Screen name="account/wallet/payout" options={sheet([1])} />
        <Stack.Screen name="account/wallet/bank-account" options={sheet([1])} />
        <Stack.Screen name="account/wallet/pending" options={sheet([0.5, 1])} />
        <Stack.Screen name="account/delete" options={sheet([0.7, 1])} />
        <Stack.Screen name="admin" />
        <Stack.Screen name="push-prompt" options={sheet([0.5, 1])} />
        <Stack.Screen name="ai-info" options={sheet([0.5, 1])} />
        <Stack.Screen name="legal/[doc]" options={{ presentation: 'modal' }} />
      </Stack>
    </>
  );
}

/**
 * Root stack (design.md § 3.1): providers, theme, fonts, session and toasts.
 * Until Inter has loaded (or if it fails) the system font is used, so the
 * first frame waits only for the chosen theme, which is on the device.
 */
export default function RootLayout() {
  const [fontsLoaded] = useFonts(FONT_ASSETS);
  const isThemeKnown = usePreferencesLoaded();
  if (!isThemeKnown) return null;
  return (
    <GestureHandlerRootView>
      <SafeAreaProvider>
        <UiThemeProvider fontsLoaded={fontsLoaded}>
          <ToastProvider>
            <QueryProvider>
              <SessionProvider>
                <StripeGate>
                  <Navigator />
                </StripeGate>
              </SessionProvider>
            </QueryProvider>
          </ToastProvider>
        </UiThemeProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
