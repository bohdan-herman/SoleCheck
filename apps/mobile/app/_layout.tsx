import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { QueryProvider } from '../src/api/query';
import { SessionExpiryNotice } from '../src/auth/SessionExpiryNotice';
import { SessionProvider } from '../src/auth/session';
import { FONT_ASSETS } from '../src/ui/fonts';
import { UiThemeProvider, useUiTheme } from '../src/ui/theme';
import { ToastProvider } from '../src/ui/Toast';

function Navigator() {
  const { colors } = useUiTheme();
  return (
    <>
      <StatusBar style={colors.statusBar} />
      <SessionExpiryNotice />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg.canvas } }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="auth" options={{ presentation: 'modal' }} />
        <Stack.Screen
          name="login-required"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.6, 1],
            sheetGrabberVisible: true,
            contentStyle: { backgroundColor: colors.bg.raised },
          }}
        />
        <Stack.Screen
          name="verify-required"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.6, 1],
            sheetGrabberVisible: true,
            contentStyle: { backgroundColor: colors.bg.raised },
          }}
        />
        <Stack.Screen
          name="sort"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.5],
            sheetGrabberVisible: true,
            contentStyle: { backgroundColor: colors.bg.raised },
          }}
        />
        <Stack.Screen name="legal/[doc]" options={{ presentation: 'modal' }} />
      </Stack>
    </>
  );
}

/**
 * Root stack (design.md § 3.1): providers, theme, fonts, session and toasts.
 * Until Inter has loaded (or if it fails) the system font is used, so the
 * first frame never waits.
 */
export default function RootLayout() {
  const [fontsLoaded] = useFonts(FONT_ASSETS);
  return (
    <SafeAreaProvider>
      <UiThemeProvider fontsLoaded={fontsLoaded}>
        <ToastProvider>
          <QueryProvider>
            <SessionProvider>
              <Navigator />
            </SessionProvider>
          </QueryProvider>
        </ToastProvider>
      </UiThemeProvider>
    </SafeAreaProvider>
  );
}
