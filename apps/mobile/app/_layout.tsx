import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { FONT_ASSETS } from '../src/ui/fonts';
import { UiThemeProvider, useUiTheme } from '../src/ui/theme';

function Navigator() {
  const { colors } = useUiTheme();
  return (
    <>
      <StatusBar style={colors.statusBar} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg.canvas } }}>
        <Stack.Screen name="(tabs)" />
      </Stack>
    </>
  );
}

/**
 * Root stack (design.md § 3.1): providers, theme and fonts. Until Inter has
 * loaded (or if it fails) the system font is used, so the first frame never waits.
 */
export default function RootLayout() {
  const [fontsLoaded] = useFonts(FONT_ASSETS);
  return (
    <SafeAreaProvider>
      <UiThemeProvider fontsLoaded={fontsLoaded}>
        <Navigator />
      </UiThemeProvider>
    </SafeAreaProvider>
  );
}
