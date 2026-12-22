import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Platform, Pressable, Text } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { ToastProvider, useToast, type ToastAction } from './Toast';

const METRICS = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 47, left: 0, right: 0, bottom: 34 },
};

function Trigger({ action }: { action?: ToastAction }) {
  const toast = useToast();
  return (
    <Pressable
      testID="trigger"
      onPress={() => {
        toast('Filtr smazán', action);
      }}
    >
      <Text>Smazat</Text>
    </Pressable>
  );
}

function renderToast(action?: ToastAction) {
  return render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <ToastProvider>
        <Trigger {...(action ? { action } : {})} />
      </ToastProvider>
    </SafeAreaProvider>,
  );
}

const realOs = Platform.OS;
beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  Platform.OS = realOs;
});

describe('Toast (design.md § 8.10)', () => {
  it.each(['ios', 'android'] as const)('runs its action once and disappears (%s)', async (os) => {
    Platform.OS = os;
    const onPress = jest.fn();
    await renderToast({ label: 'Zpět', onPress });
    await fireEvent.press(screen.getByTestId('trigger'));
    expect(screen.getByTestId('toast')).toHaveTextContent('Filtr smazánZpět');
    await fireEvent.press(screen.getByRole('button', { name: 'Zpět' }));
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId('toast')).toBeNull();
  });

  it('lets touches outside the action through', async () => {
    await renderToast();
    await fireEvent.press(screen.getByTestId('trigger'));
    expect(screen.getByTestId('toast').props.pointerEvents).toBe('box-none');
    expect(screen.queryByTestId('toast-action')).toBeNull();
  });

  it('goes away by itself', async () => {
    await renderToast();
    await fireEvent.press(screen.getByTestId('trigger'));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(6_000);
    });
    expect(screen.queryByTestId('toast')).toBeNull();
  });
});
