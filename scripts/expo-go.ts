/**
 * iOS runs only in Expo Go (decisions.md: no Apple Developer account), which
 * contains a fixed set of native modules. Every native dependency of the app
 * must be one of them (ADR-02).
 *
 * The list holds the modules architecture.md § 4.2 and design.md § 10.1 plan
 * to use, all marked "Included in Expo Go" in the Expo SDK 58 docs and
 * versioned in SDK 58's bundledNativeModules.json (checked 2026-12-21). The
 * script also fails if an installed module stops being SDK-versioned. Add a
 * module here only after the same check; when a listed module is installed,
 * re-check it on React Native Directory (`expoGo: true`).
 */
export const EXPO_GO_MODULES = new Set([
  '@react-native-async-storage/async-storage',
  '@react-native-community/datetimepicker', // design.md § 10.2 (AD8); docs, SDK version and Directory checked 2026-12-28
  '@shopify/flash-list',
  '@stripe/stripe-react-native',
  'expo',
  'expo-camera',
  'expo-clipboard',
  'expo-constants',
  'expo-crypto',
  'expo-font',
  'expo-haptics',
  'expo-image',
  'expo-image-manipulator',
  'expo-image-picker',
  'expo-linking',
  'expo-network',
  'expo-notifications', // local notifications only in Expo Go; remote push needs the Android build
  'expo-router',
  'expo-screen-capture', // review-m8.md SEC-011; docs and SDK version checked 2026-12-28
  'expo-secure-store',
  'expo-status-bar',
  'expo-web-browser',
  'react-native',
  'react-native-gesture-handler',
  'react-native-reanimated',
  'react-native-safe-area-context',
  'react-native-screens',
  'react-native-svg',
  'react-native-webview',
  'react-native-worklets',
]);

export type Dependency = { name: string; native: boolean; versionedBySdk: boolean };

/** Problems that would break the app in Expo Go, one message per dependency. */
export function expoGoViolations(dependencies: readonly Dependency[]): string[] {
  return dependencies.flatMap(({ name, native, versionedBySdk }) => {
    if (!native) return [];
    if (!EXPO_GO_MODULES.has(name)) return [`${name}: native module that is not part of Expo Go`];
    if (!versionedBySdk && name !== 'react-native') return [`${name}: not versioned by the Expo SDK`];
    return [];
  });
}
