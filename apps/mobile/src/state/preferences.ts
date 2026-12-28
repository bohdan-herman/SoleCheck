import AsyncStorage from '@react-native-async-storage/async-storage';
import { SizeSystem } from '@solecheck/contracts';
import { useEffect } from 'react';
import { Appearance } from 'react-native';
import { z } from 'zod';
import { create } from 'zustand';

const STORAGE_KEY = 'preferences.v1';

const ThemeSchema = z.enum(['system', 'light', 'dark']);
export type ThemeChoice = z.infer<typeof ThemeSchema>;

/** A value this version cannot read falls back alone and leaves the other one be. */
const PreferencesSchema = z.object({
  theme: ThemeSchema.catch('system'),
  sizeSystem: SizeSystem.catch('EU'),
});
type Preferences = z.infer<typeof PreferencesSchema>;

const DEFAULTS: Preferences = { theme: 'system', sizeSystem: 'EU' };

async function read(): Promise<Preferences> {
  try {
    const stored = await AsyncStorage.getItem(STORAGE_KEY);
    return PreferencesSchema.parse(stored === null ? DEFAULTS : JSON.parse(stored));
  } catch {
    return DEFAULTS;
  }
}

/** What the system draws for us, such as alerts and the keyboard, has to match as well. */
function applyTheme(theme: ThemeChoice): void {
  Appearance.setColorScheme(theme === 'system' ? 'unspecified' : theme);
}

type PreferencesState = Preferences & {
  isLoaded: boolean;
  load: () => Promise<void>;
  change: (choice: Partial<Preferences>) => void;
};

/** How the app looks on this device (U10), whoever is signed in; it stays also when an account is deleted. */
export const usePreferences = create<PreferencesState>()((set, get) => ({
  ...DEFAULTS,
  isLoaded: false,
  load: async () => {
    const preferences = await read();
    applyTheme(preferences.theme);
    set({ ...preferences, isLoaded: true });
  },
  change: (choice) => {
    if (choice.theme !== undefined) applyTheme(choice.theme);
    set(choice);
    const { theme, sizeSystem } = get();
    // Not saved: it holds until the app closes, and choosing again is all there is to do about it.
    AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ theme, sizeSystem })).catch(() => undefined);
  },
}));

/**
 * False until they are read. The splash screen stays until the root layout has
 * drawn something, so waiting here is what keeps the wrong theme from flashing.
 */
export function usePreferencesLoaded(): boolean {
  const isLoaded = usePreferences((state) => state.isLoaded);
  const load = usePreferences((state) => state.load);
  useEffect(() => {
    if (!isLoaded) void load();
  }, [isLoaded, load]);
  return isLoaded;
}
