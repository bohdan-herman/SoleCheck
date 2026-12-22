import type { ExpoConfig } from 'expo/config';

/**
 * iOS runs only in Expo Go (decisions.md: no Apple Developer account), where
 * config plugins have no effect; they apply to the Android builds from EAS.
 * Every native module must be part of Expo Go (`pnpm check:expo-go`).
 *
 * The EAS project id (`extra.eas.projectId`) is added by the author when the
 * EAS project is created (plan.md 👤 steps); no cloud resource exists yet.
 */
const config: ExpoConfig = {
  name: 'SoleCheck',
  slug: 'solecheck',
  owner: 'hermanbohdan50',
  scheme: 'solecheck',
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'automatic',
  ios: {
    bundleIdentifier: 'io.github.bohdanherman.solecheck',
    supportsTablet: false,
  },
  android: {
    package: 'io.github.bohdanherman.solecheck',
    // Session tokens and drafts must not leave the device through Android backups.
    allowBackup: false,
  },
  plugins: [
    'expo-router',
    'expo-font',
    [
      'expo-image-picker',
      {
        cameraPermission: 'SoleCheck potřebuje fotoaparát k nafocení bot do inzerátu.',
        photosPermission: 'SoleCheck potřebuje přístup k fotkám, které vyberete do inzerátu.',
        // No video is ever recorded.
        microphonePermission: false,
      },
    ],
  ],
};

export default config;
