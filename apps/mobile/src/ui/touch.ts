import { layout } from '@solecheck/design/tokens';
import { Platform } from 'react-native';

/** Smallest touch target of this platform (design.md § 9). */
export const MIN_TARGET = layout.minTarget[Platform.OS === 'android' ? 'android' : 'ios'];

/** `hitSlop` that brings a control of this visual size to the full target. */
export function slopFor(size: number): number {
  return Math.max(0, Math.ceil((MIN_TARGET - size) / 2));
}
