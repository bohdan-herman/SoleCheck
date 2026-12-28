import { useFocusEffect } from 'expo-router';
import {
  allowScreenCaptureAsync,
  disableAppSwitcherProtectionAsync,
  enableAppSwitcherProtectionAsync,
  preventScreenCaptureAsync,
} from 'expo-screen-capture';
import { useCallback } from 'react';
import { Platform } from 'react-native';

/** Nothing can be read through it. */
const FULL_BLUR = 1;

const protect = () =>
  Platform.OS === 'ios' ? enableAppSwitcherProtectionAsync(FULL_BLUR) : preventScreenCaptureAsync();
const release = () =>
  Platform.OS === 'ios' ? disableAppSwitcherProtectionAsync() : allowScreenCaptureAsync();

/**
 * While its screen is in front, the app switcher shows a blurred picture of it
 * on iOS and none at all on Android, where screenshots are blocked with it.
 * The system may take that picture before React has drawn the screen without
 * what must not be on it.
 */
export function useScreenProtection(): void {
  useFocusEffect(
    useCallback(() => {
      // The screen forgets its secret by itself as well, so a phone that cannot do this only loses the second lock.
      protect().catch(() => undefined);
      return () => {
        release().catch(() => undefined);
      };
    }, []),
  );
}
