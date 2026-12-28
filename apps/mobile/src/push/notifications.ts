import AsyncStorage from '@react-native-async-storage/async-storage';
import type { PushTokenInput } from '@solecheck/contracts';
import Constants from 'expo-constants';
import { isRunningInExpoGo } from 'expo';
import { Platform } from 'react-native';
import { z } from 'zod';
import { requestNoContent } from '../api/client';
import { loadNotifications } from './module';

/**
 * Remote notifications exist only in the Android build (ADR-12). Expo Go has
 * none: on Android merely loading the module there throws, so it is loaded
 * when it is certain to work. On iOS the WebSocket stands in (design.md § 10.4).
 */
export function pushSupported(): boolean {
  return Platform.OS === 'android' && !isRunningInExpoGo();
}

/** The same name as in the messages of the server (server/notify/expo-push.ts). */
const CHANNEL = 'default';
/** What the server has to forget when this user signs out here. */
const TOKEN_KEY = 'push-token';
const ASKED_KEY = 'push-asked';
/** Switched off in U10: the permission of the system stays, but this device registers no more. */
const OFF_KEY = 'push-off';

/** Set once the author has created the EAS project (plan.md M4.4 👤); without it there are no tokens. */
const Extra = z.object({ eas: z.object({ projectId: z.string() }) });
const projectId = () => Extra.safeParse(Constants.expoConfig?.extra).data?.eas.projectId ?? null;

/**
 * Tells the server where to reach this device, if notifications are allowed.
 * After every sign-in and start: tokens change, and the server needs to know
 * which are still in use. Never fails: without pushes the app works the same.
 */
export async function registerPush(sessionToken: string): Promise<void> {
  const project = projectId();
  if (!pushSupported() || project === null) return;
  try {
    if (!(await isPushOn())) return;
    const notifications = await loadNotifications();
    await notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Zprávy a inzeráty',
      importance: notifications.AndroidImportance.HIGH,
    });
    const { data: token } = await notifications.getExpoPushTokenAsync({ projectId: project });
    const body: PushTokenInput = { token, platform: 'android' };
    // Before the request: should its answer get lost, a sign-out still knows the token.
    await AsyncStorage.setItem(TOKEN_KEY, token);
    await requestNoContent('/me/push-tokens', { method: 'POST', token: sessionToken, body });
  } catch {
    // Offline, or Google Play services are missing: the next start tries again.
  }
}

/**
 * The token to give up when signing out, if this device has one. Never fails:
 * the session has to end on the server whatever the storage does.
 */
export async function takePushToken(): Promise<string | null> {
  let token: string | null;
  try {
    token = await AsyncStorage.getItem(TOKEN_KEY);
  } catch {
    // The server cannot be told which token to forget, so the device gives it up itself.
    void unregisterDevice();
    return null;
  }
  // Left behind it does no harm: the next registration here writes over it.
  if (token !== null) await AsyncStorage.removeItem(TOKEN_KEY).catch(() => undefined);
  return token;
}

/** For a sign-out the server has not heard about: no notification may reach this device any more. */
export async function unregisterDevice(): Promise<void> {
  if (!pushSupported()) return;
  try {
    await (await loadNotifications()).unregisterForNotificationsAsync();
  } catch {
    // Nothing was registered, or it is out of our hands; the server stops after 30 days without use.
  }
}

/** Whether to explain and ask: only once, and only if the system would still show its question. */
export async function shouldAskForPush(): Promise<boolean> {
  if (!pushSupported() || projectId() === null) return false;
  try {
    if ((await AsyncStorage.getItem(ASKED_KEY)) !== null) return false;
    const { granted, canAskAgain } = await (await loadNotifications()).getPermissionsAsync();
    return !granted && canAskAgain;
  } catch {
    return false;
  }
}

export function rememberAsked(): Promise<void> {
  return AsyncStorage.setItem(ASKED_KEY, 'yes');
}

/** What this device was told about notifications; the permission itself is the system's. */
export async function forgetPushChoices(): Promise<void> {
  await Promise.all([ASKED_KEY, OFF_KEY].map((key) => AsyncStorage.removeItem(key)));
}

/** Allowed by the system and not switched off here. */
export async function isPushOn(): Promise<boolean> {
  if (!pushSupported()) return false;
  try {
    if ((await AsyncStorage.getItem(OFF_KEY)) !== null) return false;
    return (await (await loadNotifications()).getPermissionsAsync()).granted;
  } catch {
    return false;
  }
}

/**
 * The switch of U10. Off gives the token up, so nothing sent to it arrives and
 * the server stops trying. False when the system does not allow notifications
 * and does not ask any more: only its own settings can change that.
 */
export async function switchPush(isOn: boolean, sessionToken: string): Promise<boolean> {
  if (!isOn) {
    await AsyncStorage.setItem(OFF_KEY, 'yes');
    await unregisterDevice();
    return true;
  }
  if (!(await askForPush())) return false;
  await AsyncStorage.removeItem(OFF_KEY);
  await registerPush(sessionToken);
  return true;
}

/** The question of the system; true if the answer is yes. */
export async function askForPush(): Promise<boolean> {
  try {
    return (await (await loadNotifications()).requestPermissionsAsync()).granted;
  } catch {
    return false;
  }
}
