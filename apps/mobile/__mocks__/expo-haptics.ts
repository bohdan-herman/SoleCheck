// Haptics do nothing under Jest.
export const NotificationFeedbackType = { Success: 'success', Warning: 'warning', Error: 'error' } as const;

export function notificationAsync(): Promise<void> {
  return Promise.resolve();
}
