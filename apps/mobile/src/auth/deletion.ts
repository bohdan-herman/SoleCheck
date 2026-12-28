import AsyncStorage from '@react-native-async-storage/async-storage';
import { ApiError } from '../api/client';

/**
 * Set while the server has been asked to delete the account and has not said
 * yes or no. If the answer got lost, the next 401 is that answer: the account
 * is gone, and everything of it has to go from the device too (architecture.md
 * § 10.5). Only the fact, nothing about whose account it is.
 */
const KEY = 'account-deletion';

export async function isDeletionUnanswered(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) !== null;
  } catch {
    return false;
  }
}

/** A device that cannot store it can still delete the account; only a lost answer looks like an expired session then. */
export async function rememberDeletion(): Promise<void> {
  await AsyncStorage.setItem(KEY, 'asked').catch(() => undefined);
}

export async function forgetDeletion(): Promise<void> {
  await AsyncStorage.removeItem(KEY).catch(() => undefined);
}

/** No connection, or a failure on the way back: the account may be gone or not. */
export function isLostAnswer(error: unknown): boolean {
  return !(error instanceof ApiError) || error.status >= 500;
}
