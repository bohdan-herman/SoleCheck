import { beforeEach, describe, expect, it } from '@jest/globals';
import * as SecureStore from 'expo-secure-store';
import { calls, memory, resetMock } from '../../__mocks__/expo-secure-store';
import { clearToken, readToken, saveToken } from './token-store';

beforeEach(() => {
  resetMock();
});

describe('token store (architecture.md § 10.1)', () => {
  it('keeps the token in SecureStore, readable only while unlocked on this device', async () => {
    await saveToken('session-token.signature');
    expect(await readToken()).toBe('session-token.signature');
    expect(calls.map((c) => c.options?.keychainAccessible)).toEqual([
      SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
      SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    ]);
  });

  it('forgets the token', async () => {
    await saveToken('t');
    await clearToken();
    expect(await readToken()).toBeNull();
    expect(memory.size).toBe(0);
  });
});
