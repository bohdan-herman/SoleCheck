import { useEffect, useEffectEvent } from 'react';
import { BackHandler } from 'react-native';

/** Android's back button does this instead of closing the screen; iOS has no such button. */
export function useHardwareBack(goBack: () => void): void {
  const onBack = useEffectEvent(goBack);
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => {
      subscription.remove();
    };
  }, []);
}
