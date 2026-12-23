// Haptics do nothing under Jest.
export const NotificationFeedbackType = { Success: 'success', Warning: 'warning', Error: 'error' } as const;

export const ImpactFeedbackStyle = { Light: 'light', Medium: 'medium', Heavy: 'heavy' } as const;

export function impactAsync(): Promise<void> {
  return Promise.resolve();
}

export function notificationAsync(): Promise<void> {
  return Promise.resolve();
}
