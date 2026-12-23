/** Loaded only where it works (`pushSupported`): in Expo Go on Android the module throws on import. */
export const loadNotifications = () => import('expo-notifications');
