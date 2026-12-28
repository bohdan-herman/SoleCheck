import AsyncStorage from '@react-native-async-storage/async-storage';
import { randomUUID } from 'expo-crypto';
import { z } from 'zod';

const KEY = 'device-id';

let known: string | null = null;

/** A random id of this installation; it says nothing about the phone. A new one on failure does no harm. */
export async function deviceId(): Promise<string> {
  if (known !== null) return known;
  const stored = z.uuid().safeParse(await AsyncStorage.getItem(KEY).catch(() => null));
  known = stored.data ?? randomUUID();
  // Not saved: this run keeps its id, the next one takes another.
  if (!stored.success) await AsyncStorage.setItem(KEY, known).catch(() => undefined);
  return known;
}

/** The next account on this phone gets an id of its own. */
export async function forgetDevice(): Promise<void> {
  known = null;
  await AsyncStorage.removeItem(KEY);
}
