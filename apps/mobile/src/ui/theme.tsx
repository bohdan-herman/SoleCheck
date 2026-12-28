import { themes, type ColorSchemeName, type ThemeColors } from '@solecheck/design/tokens';
import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';
import { usePreferences } from '../state/preferences';

type UiTheme = { scheme: ColorSchemeName; colors: ThemeColors; fontsLoaded: boolean };

const UiThemeContext = createContext<UiTheme>({ scheme: 'light', colors: themes.light, fontsLoaded: false });

/** Light or dark colour roles from the design tokens: as chosen in U10, or following the OS setting. */
export function UiThemeProvider({ fontsLoaded, children }: { fontsLoaded: boolean; children: ReactNode }) {
  const system: ColorSchemeName = useColorScheme() === 'dark' ? 'dark' : 'light';
  const theme = usePreferences((state) => state.theme);
  const scheme = theme === 'system' ? system : theme;
  const value = useMemo(() => ({ scheme, colors: themes[scheme], fontsLoaded }), [scheme, fontsLoaded]);
  return <UiThemeContext.Provider value={value}>{children}</UiThemeContext.Provider>;
}

export function useUiTheme(): UiTheme {
  return useContext(UiThemeContext);
}

export function useColors(): ThemeColors {
  return useContext(UiThemeContext).colors;
}
