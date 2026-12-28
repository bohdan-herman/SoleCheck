import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Appearance } from 'react-native';
import { usePreferences } from './preferences';

const preferences = () => usePreferences.getState();
/** The app after a restart: memory is gone, the device's storage is not. */
const restart = async () => {
  usePreferences.setState(usePreferences.getInitialState(), true);
  await preferences().load();
};

beforeEach(async () => {
  await AsyncStorage.clear();
  await restart();
});

describe('preferences of U10', () => {
  it('start with the theme of the system and EU sizes', () => {
    expect(preferences()).toMatchObject({ theme: 'system', sizeSystem: 'EU', isLoaded: true });
  });

  it('come back after a restart, and the system draws its own parts to match', async () => {
    const setColorScheme = jest.spyOn(Appearance, 'setColorScheme').mockReturnValue(undefined);
    preferences().change({ theme: 'dark' });
    preferences().change({ sizeSystem: 'UK' });
    expect(setColorScheme.mock.calls).toEqual([['dark']]);
    await restart();
    expect(preferences()).toMatchObject({ theme: 'dark', sizeSystem: 'UK' });
    expect(setColorScheme).toHaveBeenLastCalledWith('dark');
    preferences().change({ theme: 'system' });
    expect(setColorScheme).toHaveBeenLastCalledWith('unspecified');
  });

  it('fall back one by one when this version cannot read them', async () => {
    await AsyncStorage.setItem('preferences.v1', JSON.stringify({ theme: 'sepia', sizeSystem: 'US' }));
    await restart();
    expect(preferences()).toMatchObject({ theme: 'system', sizeSystem: 'US' });
    await AsyncStorage.setItem('preferences.v1', '{"theme":');
    await restart();
    expect(preferences()).toMatchObject({ theme: 'system', sizeSystem: 'EU', isLoaded: true });
  });

  it('do not keep the app from starting when the storage fails', async () => {
    jest.spyOn(AsyncStorage, 'getItem').mockRejectedValueOnce(new Error('broken'));
    await restart();
    expect(preferences().isLoaded).toBe(true);
  });
});
