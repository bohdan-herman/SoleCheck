// In-memory SecureStore for Jest: records the options each call used, so tests
// can check the keychain accessibility class (plan.md M1.4).
export const WHEN_UNLOCKED_THIS_DEVICE_ONLY = 'WHEN_UNLOCKED_THIS_DEVICE_ONLY';
export const WHEN_UNLOCKED = 'WHEN_UNLOCKED';

type Options = { keychainAccessible?: string };

export const memory = new Map<string, string>();
export const calls: { op: 'get' | 'set' | 'delete'; key: string; options: Options | undefined }[] = [];

export function getItemAsync(key: string, options?: Options): Promise<string | null> {
  calls.push({ op: 'get', key, options });
  return Promise.resolve(memory.get(key) ?? null);
}

export function setItemAsync(key: string, value: string, options?: Options): Promise<void> {
  calls.push({ op: 'set', key, options });
  memory.set(key, value);
  return Promise.resolve();
}

export function deleteItemAsync(key: string, options?: Options): Promise<void> {
  calls.push({ op: 'delete', key, options });
  memory.delete(key);
  return Promise.resolve();
}

export function resetMock(): void {
  memory.clear();
  calls.length = 0;
}
