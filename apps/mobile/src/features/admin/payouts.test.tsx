import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AdminPayout } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { setStringAsync } from 'expo-clipboard';
import { router } from 'expo-router';
import * as ScreenCapture from 'expo-screen-capture';
import { renderRouter } from 'expo-router/testing-library';
import { AppState, Platform } from 'react-native';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { apiError, installFetch, json, type FetchMock } from '../../test/api';
import { march } from '../../test/orders';
import { adminPayout, IBAN, payoutId, payoutsServer } from '../../test/payouts';
import { pressAlert, spyOnAlert } from '../../test/selling';
import { FakeSocket } from '../../test/socket';

jest.mock('expo-clipboard', () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));

/** AD9 and AD9a through the real routes. */
let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;
const realOs = Platform.OS;
let appStateListeners: Set<(state: string) => void>;
const changeAppState = (state: string) =>
  act(() => {
    for (const listener of [...appStateListeners]) listener(state);
  });

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  FakeSocket.install();
  fetchMock = installFetch();
  alert = spyOnAlert();
  appStateListeners = new Set();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    const added = listener as (state: string) => void;
    appStateListeners.add(added);
    return {
      remove: () => {
        appStateListeners.delete(added);
      },
    };
  });
  await saveToken('token-1');
});
afterEach(async () => {
  await act(() => Promise.resolve());
  fetchMock.mockReset();
  Platform.OS = realOs;
});

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const shows = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });
const row = (n: number) => `payout-${payoutId(n)}`;
const detail = `/admin/payouts/${payoutId(1)}`;
const FULL = 'CZ65 0800 0000 1920 0014 5399';

async function open(url: string, payouts: AdminPayout[], first: string) {
  const api = payoutsServer(fetchMock, payouts);
  const app = await renderRouter('./app', { initialUrl: url });
  await shows(first);
  return { ...api, app };
}
const openPayout = (overrides: Partial<AdminPayout> = {}) =>
  open(detail, [adminPayout(1, overrides)], 'payout');

describe('AD9', () => {
  it('leads from the administration through the segments to a payout', async () => {
    const paid = adminPayout(2, { status: 'paid', amountCzk: 900, decidedAt: march(13), paidAt: march(13) });
    const { app } = await open('/admin', [adminPayout(1), paid], 'admin-payouts');
    await press('admin-payouts');
    await shows(row(1));
    expect(screen.getByTestId(row(1))).toHaveTextContent(/Petr Svoboda.*•••• 5399 · 12\. 3\..*2\s000\sKč/);
    await fireEvent.press(screen.getByLabelText('Schválené'));
    await shows('payouts-empty');
    await fireEvent.press(screen.getByLabelText('Vyplacené'));
    await shows(row(2));
    await press(row(2));
    await shows('payout');
    expect(app.getPathname()).toBe(`/admin/payouts/${payoutId(2)}`);
    expect(screen.queryByTestId('payout-actions')).toBeNull();
  });
});

describe('the account number', () => {
  it('is shown and copied only after it was asked for', async () => {
    const { reveals } = await openPayout();
    expect(screen.getByText('•••• 5399')).toBeOnTheScreen();
    expect(screen.getByText('Petr Svoboda st.')).toBeOnTheScreen();
    expect(reveals).toEqual([]);
    await press('reveal-iban');
    await waitFor(() => {
      expect(screen.getByText(FULL)).toBeOnTheScreen();
    });
    await press('copy-IBAN');
    expect(setStringAsync).toHaveBeenCalledWith(IBAN);
    expect(reveals).toEqual([payoutId(1)]);
  });

  it('is gone after leaving the screen, and is kept nowhere', async () => {
    const { reveals } = await openPayout();
    await press('reveal-iban');
    await waitFor(() => {
      expect(screen.getByText(FULL)).toBeOnTheScreen();
    });
    await press('pay-payout');
    await shows('paid-sheet');
    await act(() => {
      router.back();
    });
    await shows('reveal-iban');
    expect(screen.queryByText(FULL)).toBeNull();
    expect(reveals).toHaveLength(1);
    const stored = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(stored)).not.toContain('19200014');
  });

  it('is not shown when the answer comes after the screen was left', async () => {
    const { server } = await openPayout();
    let answer: (response: Response) => void = () => undefined;
    server.details = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await press('reveal-iban');
    await press('pay-payout');
    await shows('paid-sheet');
    await act(async () => {
      answer(json(200, { iban: IBAN, accountHolder: 'Petr Svoboda st.' }));
      await Promise.resolve();
    });
    await act(() => {
      router.back();
    });
    await shows('reveal-iban');
    expect(screen.queryByText(FULL)).toBeNull();
  });

  it.each(['inactive', 'background'])('is gone as soon as the app is %s', async (state) => {
    const { reveals } = await openPayout();
    await press('reveal-iban');
    await waitFor(() => {
      expect(screen.getByText(FULL)).toBeOnTheScreen();
    });
    await changeAppState(state);
    expect(screen.queryByText(FULL)).toBeNull();
    await changeAppState('active');
    expect(screen.queryByText(FULL)).toBeNull();
    expect(screen.getByTestId('reveal-iban')).toBeEnabled();
    expect(reveals).toHaveLength(1);
  });

  it('is not shown when the answer comes while the app is in the background', async () => {
    const { server } = await openPayout();
    let answer: (response: Response) => void = () => undefined;
    server.details = () =>
      new Promise((resolve) => {
        answer = resolve;
      });
    await press('reveal-iban');
    await changeAppState('inactive');
    await act(async () => {
      answer(json(200, { iban: IBAN, accountHolder: 'Petr Svoboda st.' }));
      await Promise.resolve();
    });
    expect(screen.queryByText(FULL)).toBeNull();
  });

  it.each([
    ['ios', ScreenCapture.enableAppSwitcherProtectionAsync, ScreenCapture.disableAppSwitcherProtectionAsync],
    ['android', ScreenCapture.preventScreenCaptureAsync, ScreenCapture.allowScreenCaptureAsync],
  ] as const)('is kept out of the pictures the system takes on %s', async (os, protect, release) => {
    Platform.OS = os;
    await openPayout();
    expect(protect).toHaveBeenCalledTimes(1);
    expect(release).not.toHaveBeenCalled();
    await press('pay-payout');
    await shows('paid-sheet');
    expect(release).toHaveBeenCalledTimes(1);
    await act(() => {
      router.back();
    });
    await shows('reveal-iban');
    expect(protect).toHaveBeenCalledTimes(2);
  });

  it('says that it could not be shown', async () => {
    const { server } = await openPayout();
    server.details = () => apiError(500, 'internal_error');
    await press('reveal-iban');
    await shows('toast');
    expect(screen.getByTestId('reveal-iban')).toBeEnabled();
  });
});

describe('a decision', () => {
  it('approves after a question', async () => {
    const { steps } = await openPayout();
    await press('approve-payout');
    expect(steps).toEqual([]);
    await act(async () => {
      pressAlert(alert, 'Schválit');
      pressAlert(alert, 'Schválit');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('payout-status')).toHaveTextContent('Schváleno, odesíláme');
    });
    expect(steps.map(({ body }) => body)).toEqual([{ action: 'approve' }]);
    expect(screen.queryByTestId('approve-payout')).toBeNull();
    expect(screen.getByTestId('pay-payout')).toBeEnabled();
  });

  it('marks as paid right away, with or without a reference', async () => {
    const { steps, app } = await openPayout();
    await press('pay-payout');
    await shows('paid-sheet');
    await fireEvent.changeText(screen.getByTestId('bank-reference'), ' 2026-000123 ');
    await press('paid-sheet-confirm');
    await waitFor(() => {
      expect(app.getPathname()).toBe(detail);
    });
    expect(steps).toEqual([
      {
        path: `${detail}/decision`,
        body: { action: 'mark_paid', bankReference: '2026-000123' },
        key: expect.any(String),
      },
    ]);
    await waitFor(() => {
      expect(screen.getByTestId('payout-status')).toHaveTextContent('Vyplaceno');
    });
    expect(screen.getByText('2026-000123')).toBeOnTheScreen();
    expect(screen.queryByTestId('payout-actions')).toBeNull();
  });

  it('rejects only with a reason', async () => {
    const { steps, app } = await openPayout({ status: 'approved', decidedAt: march(13) });
    await press('reject-payout');
    await shows('reject-payout-sheet');
    await fireEvent.changeText(screen.getByTestId('payout-reason'), '   ');
    expect(screen.getByTestId('reject-payout-sheet-confirm')).toBeDisabled();
    await fireEvent.changeText(screen.getByTestId('payout-reason'), 'Jméno nesouhlasí.');
    await press('reject-payout-sheet-confirm');
    await waitFor(() => {
      expect(app.getPathname()).toBe(detail);
    });
    expect(steps.map(({ body }) => body)).toEqual([{ action: 'reject', reason: 'Jméno nesouhlasí.' }]);
    await waitFor(() => {
      expect(screen.getByText('Jméno nesouhlasí.')).toBeOnTheScreen();
    });
  });

  it('is sent again with the same key after a lost answer', async () => {
    const { server, steps } = await openPayout();
    await press('pay-payout');
    await shows('paid-sheet');
    server.answer = () => Promise.reject(new TypeError('offline'));
    await press('paid-sheet-confirm');
    await shows('paid-sheet-error');
    await press('paid-sheet-confirm');
    await waitFor(() => {
      expect(steps).toHaveLength(2);
    });
    expect(steps[0]).toEqual(steps[1]);
  });

  it('gives way to a colleague who was faster', async () => {
    const { server, app } = await openPayout();
    await press('pay-payout');
    await shows('paid-sheet');
    server.answer = () => {
      server.payouts = [adminPayout(1, { status: 'rejected', rejectReason: 'Test', decidedAt: march(13) })];
      return apiError(409, 'invalid_state');
    };
    await press('paid-sheet-confirm');
    await waitFor(() => {
      expect(app.getPathname()).toBe(detail);
    });
    expect(screen.getByTestId('toast')).toHaveTextContent('Tuto výplatu už vyřídil jiný administrátor.');
    await waitFor(() => {
      expect(screen.getByTestId('payout-status')).toHaveTextContent('Zamítnuto');
    });
  });
});
