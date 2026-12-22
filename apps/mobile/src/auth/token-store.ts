import * as SecureStore from 'expo-secure-store';

/**
 * The session token lives only here (architecture.md § 10.1): the device
 * keychain / keystore, readable while the device is unlocked, never synced to
 * another device or into a backup. Not in AsyncStorage, not in logs.
 */
const KEY = 'solecheck.session-token';
const OPTIONS: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

export function readToken(): Promise<string | null> {
  return SecureStore.getItemAsync(KEY, OPTIONS);
}

export function saveToken(token: string): Promise<void> {
  return SecureStore.setItemAsync(KEY, token, OPTIONS);
}

export function clearToken(): Promise<void> {
  return SecureStore.deleteItemAsync(KEY, OPTIONS);
}
