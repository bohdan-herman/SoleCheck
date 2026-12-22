export const MAX_SCALE = 4;
export const DOUBLE_TAP_SCALE = 2.5;

/** How far a photo may be moved so that its edge does not come inside the screen. Runs on the UI thread. */
export function clampOffset(offset: number, size: number, scale: number): number {
  'worklet';
  const limit = Math.max(0, (size * scale - size) / 2);
  return Math.min(Math.max(offset, -limit), limit);
}

/** The offset that keeps the tapped point under the finger at the new scale. */
export function offsetForTap(point: number, size: number, scale: number): number {
  'worklet';
  return clampOffset((size / 2 - point) * (scale - 1), size, scale);
}
