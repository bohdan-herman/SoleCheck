import { useCallback, useEffect, useState } from 'react';
import { AppState, Linking } from 'react-native';
import { useSession } from '../auth/session';
import { isPushOn, switchPush } from './notifications';

/** «Push oznámení» of U10. Looks again when the user returns from the settings of the system. */
export function usePushSwitch() {
  const { state } = useSession();
  const [isOn, setIsOn] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const look = useCallback(() => void isPushOn().then(setIsOn), []);
  useEffect(() => {
    look();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'active') look();
    });
    return () => {
      subscription.remove();
    };
  }, [look]);

  const change = async (next: boolean) => {
    if (state.status !== 'signedIn') return;
    setIsBusy(true);
    try {
      if (!(await switchPush(next, state.token))) await Linking.openSettings();
    } catch {
      // Whatever has not worked, the switch below shows how things are.
    }
    look();
    setIsBusy(false);
  };
  return { isOn, isBusy, change };
}
