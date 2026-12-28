import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Network from 'expo-network';
import { renderRouter } from 'expo-router/testing-library';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { apiError, installFetch, type FetchMock } from '../../test/api';
import { orderId } from '../../test/orders';
import { payoutId } from '../../test/payouts';
import { pressAlert, spyOnAlert } from '../../test/selling';
import { FakeSocket } from '../../test/socket';
import { movement, movementId, payout, WALLET, walletServer } from '../../test/wallet';
import { groupedAccount } from './BankAccountFields';

/** U7, U8 and U8a through the real routes. The accounts are published examples. */
const IBAN = 'CZ6508000000192000145399';
const HOME = '/account/wallet';
const network = jest.spyOn(Network, 'useNetworkState');
let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  FakeSocket.install();
  fetchMock = installFetch();
  alert = spyOnAlert();
  network.mockReturnValue({ isConnected: true, isInternetReachable: true });
  await saveToken('token-1');
});
afterEach(async () => {
  await act(() => Promise.resolve());
  fetchMock.mockReset();
});

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const type = (testID: string, text: string) => fireEvent.changeText(screen.getByTestId(testID), text);
const shows = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });

async function open(state: Parameters<typeof walletServer>[1] = {}, first = 'wallet-balance', url = HOME) {
  const api = walletServer(fetchMock, state);
  const app = await renderRouter('./app', { initialUrl: url });
  await shows(first);
  return { ...api, app };
}
async function openPayout(state: Parameters<typeof walletServer>[1] = {}) {
  const api = await open(state);
  await press('withdraw');
  await shows('payout-sheet');
  return api;
}
async function confirm() {
  await press('payout-sheet-confirm');
  await act(async () => {
    pressAlert(alert, 'Odeslat');
    await Promise.resolve();
  });
}
const isHome = (app: { getPathname: () => string }) =>
  waitFor(() => {
    expect(app.getPathname()).toBe(HOME);
  });

describe('U7', () => {
  it('shows the money, the account, the payouts and the movements', async () => {
    const { app } = await open({
      payouts: [payout(1, { status: 'rejected', rejectReason: 'Jméno nesouhlasí.' })],
      movements: [
        movement(1),
        movement(2, {
          kind: 'payout_requested',
          title: 'Výplata na účet …5399',
          payoutStatus: 'rejected',
          amountCzk: -2000,
          orderId: null,
          payoutId: payoutId(1),
        }),
      ],
    });
    expect(screen.getByTestId('wallet-balance')).toHaveTextContent(
      /K výplatě12\s480\sKč.*Čeká na převzetí 5\s890\sKč/,
    );
    expect(screen.queryByText(/Ve výplatě/)).toBeNull();
    await shows('bank-account');
    expect(screen.getByText('IBAN •••• 5399 · Jana Nováková')).toBeOnTheScreen();
    await shows(`payout-${payoutId(1)}`);
    expect(screen.getByTestId(`payout-${payoutId(1)}`)).toHaveTextContent(
      /2\s000\sKč · •••• 5399.*Zamítnuto.*Jméno nesouhlasí\./,
    );
    await shows(`movement-${movementId(1)}`);
    expect(screen.getByTestId(`movement-${movementId(1)}`)).toHaveTextContent(
      /Prodej · Nike Dunk Low.*Peníze uvolněny · 12\. 3\..*\+5\s990\sKč/,
    );
    expect(screen.getByTestId(`movement-${movementId(2)}`)).toHaveTextContent(
      /Výplata na účet …5399.*Žádost o výplatu.*Zamítnuto.*−2\s000\sKč/,
    );
    await press(`movement-${movementId(2)}`);
    expect(app.getPathname()).toBe(HOME);
    await press(`movement-${movementId(1)}`);
    expect(app.getPathname()).toBe(`/account/sales/${orderId(1)}`);
  });

  it('says what it means that money is waiting', async () => {
    await open();
    await press('pending-info');
    await shows('pending-sheet');
    expect(screen.getByText(/nejpozději 14 dní po odeslání/)).toBeOnTheScreen();
  });

  it('is empty before the first sale', async () => {
    await open({
      wallet: { ...WALLET, availableCzk: 0, pendingCzk: 0, hasPayoutDetails: false },
      details: null,
    });
    await shows('movements-empty');
    expect(screen.getByText('Zatím žádné pohyby')).toBeOnTheScreen();
    await shows('bank-account');
    expect(screen.getByText('Přidat bankovní účet')).toBeOnTheScreen();
  });

  it.each([
    ['too little money', { availableCzk: 199 }, /^Minimální výplata je 200\sKč$/],
    [
      'an open request',
      { availableCzk: 5000, payoutReservedCzk: 2000 },
      /^Výplata 2\s000\sKč se zpracovává$/,
    ],
  ])('does not ask for money with %s, and says why', async (_, wallet, hint) => {
    await open({ wallet: { ...WALLET, ...wallet } });
    expect(screen.getByTestId('withdraw')).toBeDisabled();
    expect(screen.getByTestId('withdraw-hint')).toHaveTextContent(hint);
  });

  it('asks again after a failure', async () => {
    const api = walletServer(fetchMock);
    api.server.isDown = true;
    await renderRouter('./app', { initialUrl: HOME });
    await waitFor(
      () => {
        expect(screen.getByText('Zkusit znovu')).toBeOnTheScreen();
      },
      { timeout: 4000 },
    );
    api.server.isDown = false;
    await fireEvent.press(screen.getByText('Zkusit znovu'));
    await shows('wallet-balance');
  });

  it('says that it needs a connection when there is nothing to show yet', async () => {
    network.mockReturnValue({ isConnected: false, isInternetReachable: false });
    walletServer(fetchMock);
    await renderRouter('./app', { initialUrl: HOME });
    await waitFor(() => {
      expect(screen.getByText('Vyžaduje připojení')).toBeOnTheScreen();
    });
    expect(screen.queryByTestId('withdraw')).toBeNull();
  });

  it('is opened from the account, where the money can be seen already', async () => {
    const { app } = await open({}, 'account-wallet', '/account');
    await waitFor(() => {
      expect(screen.getByTestId('account-wallet')).toHaveTextContent(/Peněženka12\s480\sKč/);
    });
    await press('account-wallet');
    await isHome(app);
  });
});

describe('U8', () => {
  it('asks for everything there is, to the saved account, after a question', async () => {
    const { steps, app } = await openPayout();
    expect(screen.getByTestId('payout-amount').props.value).toMatch(/^12\s480$/);
    expect(screen.getByText(/^Na účet IBAN •••• 5399\./)).toBeOnTheScreen();
    expect(screen.queryByTestId('account-number')).toBeNull();
    await press('payout-sheet-confirm');
    expect(alert).toHaveBeenCalledWith(
      expect.stringMatching(/^Odeslat žádost o výplatu 12\s480\sKč na účet •••• 5399\?$/),
      undefined,
      expect.any(Array),
    );
    expect(steps).toEqual([]);
    // Two quick taps are one request.
    await act(async () => {
      pressAlert(alert, 'Odeslat');
      pressAlert(alert, 'Odeslat');
      await Promise.resolve();
    });
    await isHome(app);
    expect(steps).toEqual([
      { path: '/wallet/payouts', body: { amountCzk: 12_480 }, key: expect.any(String) },
    ]);
    expect(screen.getByTestId('toast')).toHaveTextContent('Žádost o výplatu odeslána');
    await waitFor(() => {
      expect(screen.getByTestId('withdraw-hint')).toHaveTextContent(/se zpracovává/);
    });
    expect(screen.getByTestId('wallet-balance')).toHaveTextContent(/Ve výplatě 12\s480\sKč/);
  });

  it('checks the sum', async () => {
    await openPayout();
    const confirmButton = () => screen.getByTestId('payout-sheet-confirm');
    await type('payout-amount', '199');
    expect(screen.getByText(/^Minimální výplata je 200\sKč$/)).toBeOnTheScreen();
    expect(confirmButton()).toBeDisabled();
    await type('payout-amount', '12 481');
    expect(screen.getByText('Částka je vyšší než zůstatek')).toBeOnTheScreen();
    expect(confirmButton()).toBeDisabled();
    await type('payout-amount', '');
    expect(confirmButton()).toBeDisabled();
    await type('payout-amount', '0200 Kč');
    expect(confirmButton()).toBeEnabled();
    expect(confirmButton()).toHaveTextContent(/^Požádat o výplatu 200\sKč$/);
    await press('payout-all');
    expect(confirmButton()).toHaveTextContent(/^Požádat o výplatu 12\s480\sKč$/);
  });

  it('waits for the connection', async () => {
    await openPayout();
    network.mockReturnValue({ isConnected: false, isInternetReachable: false });
    await type('payout-amount', '500');
    expect(screen.getByTestId('payout-sheet-confirm')).toBeDisabled();
    expect(screen.getAllByText('Vyžaduje připojení').length).toBeGreaterThan(0);
  });

  it('takes a Czech number and sends the IBAN, remembered when asked to', async () => {
    const { steps, app } = await openPayout({ details: null });
    expect(screen.getByTestId('payout-sheet-confirm')).toBeDisabled();
    expect(screen.getByTestId('account-holder').props.value).toBe('Jana Nováková');
    await type('account-number', '19-2000145399/0800');
    expect(screen.getByText('IBAN: CZ65 0800 0000 1920 0014 5399')).toBeOnTheScreen();
    await press('remember-account');
    await type('payout-amount', '500');
    await confirm();
    await isHome(app);
    expect(steps.map(({ body }) => body)).toEqual([
      {
        amountCzk: 500,
        bankAccount: { iban: IBAN, accountHolder: 'Jana Nováková' },
        saveBankAccount: true,
      },
    ]);
    const stored = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    expect(JSON.stringify(stored)).not.toContain('2000145399');
  });

  it('keeps the key when the answer has got lost, so that it is one payout', async () => {
    const { server, steps } = await openPayout();
    server.answer = () => Promise.reject(new TypeError('offline'));
    await confirm();
    await shows('payout-sheet-error');
    await confirm();
    await waitFor(() => {
      expect(steps).toHaveLength(2);
    });
    expect(steps[0]).toEqual(steps[1]);
  });

  it('goes back to the wallet when there is a request already', async () => {
    const { server, app } = await openPayout();
    server.answer = () => {
      server.wallet = { ...WALLET, availableCzk: 480, payoutReservedCzk: 12_000 };
      return apiError(409, 'payout_open');
    };
    await confirm();
    await isHome(app);
    expect(screen.getByTestId('toast')).toHaveTextContent('Už máte jednu žádost v řízení');
    await waitFor(() => {
      expect(screen.getByTestId('withdraw')).toBeDisabled();
    });
  });

  it('asks for the account when the saved one is gone', async () => {
    const { server, app } = await openPayout();
    server.answer = () => {
      server.details = null;
      return apiError(422, 'payout_details_missing');
    };
    await confirm();
    await waitFor(() => {
      expect(app.getPathname()).toBe('/account/wallet/bank-account');
    });
    await shows('bank-account-sheet');
  });

  it('says that there is less money meanwhile', async () => {
    const { server } = await openPayout();
    server.answer = () => apiError(422, 'insufficient_funds');
    await confirm();
    await shows('payout-sheet-error');
    expect(screen.getByText('Částka je vyšší než zůstatek')).toBeOnTheScreen();
  });
});

describe('U8a', () => {
  async function openAccount(state: Parameters<typeof walletServer>[1] = {}) {
    const api = await open(state);
    await shows('bank-account');
    await press('bank-account');
    await shows('bank-account-sheet');
    return api;
  }

  it('saves an IBAN, and shows only the end of it afterwards', async () => {
    const { steps, app } = await openAccount({ details: null });
    expect(screen.getByTestId('bank-account-sheet-confirm')).toBeDisabled();
    await type('account-number', 'cz6508000000192000145399');
    expect(screen.getByTestId('account-number').props.value).toBe('CZ65 0800 0000 1920 0014 5399');
    await type('account-holder', ' Jana Nová ');
    await press('bank-account-sheet-confirm');
    await isHome(app);
    expect(steps).toEqual([
      { path: '/wallet/payout-details', body: { iban: IBAN, accountHolder: 'Jana Nová' }, key: undefined },
    ]);
    await waitFor(() => {
      expect(screen.getByText('IBAN •••• 5399 · Jana Nová')).toBeOnTheScreen();
    });
    expect(screen.queryByText(/CZ65/)).toBeNull();
  });

  it('refuses a number with a mistake once it is typed', async () => {
    await openAccount();
    await type('account-number', '19-2000145398/0800');
    expect(screen.queryByText('Neplatné číslo účtu. Zkontrolujte ho.')).toBeNull();
    await fireEvent(screen.getByTestId('account-number'), 'blur');
    expect(screen.getByText('Neplatné číslo účtu. Zkontrolujte ho.')).toBeOnTheScreen();
    expect(screen.getByTestId('bank-account-sheet-confirm')).toBeDisabled();
  });

  it('says what the server thinks of it', async () => {
    const { server } = await openAccount();
    server.answer = () => apiError(422, 'invalid_iban');
    await type('account-number', IBAN);
    await press('bank-account-sheet-confirm');
    await shows('bank-account-sheet-error');
    expect(screen.getByText('Neplatné číslo účtu. Zkontrolujte ho.')).toBeOnTheScreen();
  });
});

it('puts an IBAN apart in fours and leaves a Czech number as it is', () => {
  expect(groupedAccount('cz650')).toBe('CZ65 0');
  expect(groupedAccount('CZ65 ')).toBe('CZ65');
  expect(groupedAccount('19-2000145399/08')).toBe('19-2000145399/08');
});
