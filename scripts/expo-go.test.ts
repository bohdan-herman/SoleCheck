import { describe, expect, it } from 'vitest';
import { expoGoViolations } from './expo-go.ts';

describe('expoGoViolations', () => {
  it('accepts pure JavaScript packages and Expo Go modules', () => {
    expect(
      expoGoViolations([
        { name: 'zod', native: false, versionedBySdk: false },
        { name: 'expo-router', native: true, versionedBySdk: true },
        { name: 'react-native', native: true, versionedBySdk: false },
      ]),
    ).toEqual([]);
  });

  it('rejects a native module that Expo Go does not contain', () => {
    expect(expoGoViolations([{ name: 'react-native-mmkv', native: true, versionedBySdk: false }])).toEqual([
      'react-native-mmkv: native module that is not part of Expo Go',
    ]);
  });

  it('rejects an allowed module the SDK no longer versions', () => {
    expect(expoGoViolations([{ name: 'expo-font', native: true, versionedBySdk: false }])).toEqual([
      'expo-font: not versioned by the Expo SDK',
    ]);
  });
});
