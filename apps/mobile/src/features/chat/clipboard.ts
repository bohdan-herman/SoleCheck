import { Clipboard } from 'react-native';

/**
 * React Native's own clipboard is deprecated, but still there and in Expo Go.
 * Its successor would be a new dependency (expo-clipboard); this is the one
 * place to change then.
 */
export function copyText(text: string): void {
  // eslint-disable-next-line @typescript-eslint/no-deprecated -- see above
  Clipboard.setString(text);
}
