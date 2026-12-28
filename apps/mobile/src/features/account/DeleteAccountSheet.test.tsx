import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { GoogleSignInFailed, signInWithGoogle } from '../../auth/google';
import { SessionEndNotice } from '../../auth/SessionEndNotice';
import { useCart } from '../../state/cart';
import { apiError, authSession, installFetch, json, ME, noContent, type FetchMock } from '../../test/api';
import { cartItem, resetCart } from '../../test/cart';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { DeleteAccountSheet } from './DeleteAccountSheet';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, Redirect: () => null }));
jest.mock('../../auth/google', () => ({
  ...jest.requireActual<object>('../../auth/google'),
  signInWithGoogle: jest.fn(),
}));
const google = jest.mocked(signInWithGoogle);

const TOKEN_KEY = 'solecheck.session-token';
const GOOGLE_ONLY = { ...ME, hasPassword: false, providers: ['google' as const] };
type Answer = () => Response | Promise<Response>;

let fetchMock: FetchMock;
/** What the server says, by method and path; the last answer of a list stays. */
let answers: Record<string, Answer[]>;

const calls = (operation: string) =>
  fetchMock.mock.calls.filter(([input, init]) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    return `${init?.method ?? 'GET'} ${pathname.replace('/api/v1', '')}` === operation;
  });
const tokenOf = (operation: string, call = 0) =>
  new Headers(calls(operation)[call]?.[1]?.headers).get('authorization');

beforeEach(async () => {
  resetMock();
  await resetCart();
  mockRouter = createMockRouter();
  google.mockReset();
  answers = { 'GET /me': [() => json(200, ME)], 'POST /auth/logout': [() => noContent()] };
  fetchMock = installFetch();
  fetchMock.mockImplementation((input, init) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input);
    const operation = `${init?.method ?? 'GET'} ${pathname.replace('/api/v1', '')}`;
    const queue = answers[operation] ?? [];
    const answer = queue.length > 1 ? queue.shift() : queue[0];
    return Promise.resolve(answer ? answer() : apiError(404, 'not_found'));
  });
});
afterEach(async () => {
  await AsyncStorage.clear();
});

async function renderSheet() {
  memory.set(TOKEN_KEY, 'stored.token');
  await useCart.getState().add(cartItem(1));
  await renderWithProviders(
    <>
      <SessionEndNotice />
      <DeleteAccountSheet />
    </>,
  );
  await waitFor(() => {
    expect(
      screen.queryByTestId('delete-account-password') ?? screen.queryByTestId('delete-account-google'),
    ).not.toBeNull();
  });
}

async function submitPassword(password = 'Kolo-Na-Zahrade-42') {
  await fireEvent.changeText(screen.getByTestId('delete-account-password'), password);
  await fireEvent.press(screen.getByTestId('delete-account-confirm'));
}

/** U1 of a guest, and nothing of the account on the device. */
async function expectDeleted() {
  await waitFor(() => {
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/account');
  });
  expect(screen.getByTestId('toast')).toHaveTextContent('Účet je smazaný.');
  expect(memory.size).toBe(0);
  await waitFor(async () => {
    expect(useCart.getState().items).toEqual([]);
    expect(await AsyncStorage.getAllKeys()).toEqual([]);
  });
  expect(mockRouter.push).not.toHaveBeenCalled();
}

describe('«Smazat účet» (U10)', () => {
  it('sends the password, forgets everything and shows Účet of a guest', async () => {
    answers['DELETE /me'] = [() => noContent()];
    await renderSheet();
    expect(screen.getByText(/Tuto akci nelze vrátit/)).toBeOnTheScreen();
    expect(screen.getByTestId('delete-account-confirm')).toBeDisabled();
    await submitPassword();
    await expectDeleted();
    expect(calls('DELETE /me')[0]?.[1]?.body).toBe(JSON.stringify({ password: 'Kolo-Na-Zahrade-42' }));
  });

  it.each([
    [
      'open_orders',
      409,
      'Účet teď nelze smazat: máte nedokončené objednávky. Dokončete je a zkuste to znovu.',
    ],
    ['wallet_not_empty', 409, 'Účet teď nelze smazat: v peněžence máte peníze. Nejdřív si je vyberte.'],
    ['last_admin', 409, 'Účet teď nelze smazat: jste jediný administrátor.'],
    ['rate_limited', 429, 'Příliš mnoho pokusů. Zkuste to za 15 min.'],
  ])('explains %s and leaves everything as it was', async (code, status, text) => {
    answers['DELETE /me'] = [() => apiError(status, code, { 'retry-after': '900' })];
    await renderSheet();
    await submitPassword();
    await waitFor(() => {
      expect(screen.getByTestId('delete-account-error')).toHaveTextContent(text);
    });
    expect(memory.get(TOKEN_KEY)).toBe('stored.token');
    expect(useCart.getState().items).toHaveLength(1);
    expect(await AsyncStorage.getItem('account-deletion')).toBeNull();
  });

  it('puts a wrong password under its field and never on the device', async () => {
    const setItem = jest.spyOn(AsyncStorage, 'setItem');
    answers['DELETE /me'] = [() => apiError(403, 'invalid_credentials')];
    await renderSheet();
    await submitPassword('Spatne-Heslo-1234');
    await waitFor(() => {
      expect(screen.getByText('Nesprávné heslo.')).toBeOnTheScreen();
    });
    expect(JSON.stringify(setItem.mock.calls)).not.toContain('Spatne-Heslo');
    expect(JSON.stringify([...memory.values()])).not.toContain('Spatne-Heslo');
  });

  describe('when the answer gets lost', () => {
    const lost: Answer = () => Promise.reject(new TypeError('Network request failed'));

    it('asks whether the account is still there, and finishes when it is not', async () => {
      answers['DELETE /me'] = [lost];
      await renderSheet();
      answers['GET /me'] = [() => apiError(401, 'unauthenticated')];
      await submitPassword();
      await expectDeleted();
    });

    it('says so and lets the user try again when it still is', async () => {
      answers['DELETE /me'] = [lost, () => noContent()];
      await renderSheet();
      await submitPassword();
      await waitFor(() => {
        expect(screen.getByTestId('delete-account-error')).toHaveTextContent(/Nepodařilo se spojit/);
      });
      expect(await AsyncStorage.getItem('account-deletion')).toBeNull();
      await fireEvent.press(screen.getByTestId('delete-account-confirm'));
      await expectDeleted();
    });

    it('takes the next 401 for the answer while nobody knows', async () => {
      answers['DELETE /me'] = [lost, () => apiError(401, 'unauthenticated')];
      await renderSheet();
      answers['GET /me'] = [lost];
      await submitPassword();
      await waitFor(() => {
        expect(screen.getByTestId('delete-account-error')).toBeOnTheScreen();
      });
      expect(memory.get(TOKEN_KEY)).toBe('stored.token');
      await fireEvent.press(screen.getByTestId('delete-account-confirm'));
      await expectDeleted();
    });
  });

  it('treats a 401 without an earlier attempt as an expired session, not as a deleted account', async () => {
    answers['DELETE /me'] = [() => apiError(401, 'unauthenticated')];
    await renderSheet();
    await submitPassword();
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith('/auth');
    });
    expect(screen.getByTestId('toast')).toHaveTextContent('Přihlášení vypršelo. Přihlaste se znovu.');
    expect(useCart.getState().items).toHaveLength(1);
  });
});

describe('an account with Google only', () => {
  beforeEach(() => {
    answers['GET /me'] = [() => json(200, GOOGLE_ONLY)];
  });

  it('needs a new sign-in, and deletes with the new session', async () => {
    answers['DELETE /me'] = [() => noContent()];
    google.mockResolvedValue({ ...authSession(GOOGLE_ONLY), token: 'fresh.token' });
    await renderSheet();
    expect(screen.queryByTestId('delete-account-password')).toBeNull();
    expect(screen.getByTestId('delete-account-confirm')).toBeDisabled();
    await fireEvent.press(screen.getByTestId('delete-account-google'));
    await waitFor(() => {
      expect(screen.getByTestId('delete-account-confirm')).toBeEnabled();
    });
    // The session from before is not left behind.
    expect(tokenOf('POST /auth/logout')).toBe('Bearer stored.token');
    await fireEvent.press(screen.getByTestId('delete-account-confirm'));
    await expectDeleted();
    expect(tokenOf('DELETE /me')).toBe('Bearer fresh.token');
    expect(calls('DELETE /me')[0]?.[1]?.body).toBe('{}');
  });

  it('asks the server to confirm only this user, and says when it was another Google account', async () => {
    google.mockRejectedValue(new GoogleSignInFailed('other_account'));
    await renderSheet();
    await fireEvent.press(screen.getByTestId('delete-account-google'));
    await waitFor(() => {
      expect(screen.getByTestId('delete-account-error')).toHaveTextContent(
        'Vyberte stejný Google účet, kterým jste přihlášeni.',
      );
    });
    expect(google).toHaveBeenCalledWith({ reauthUserId: ME.id });
    expect(calls('POST /auth/logout')).toEqual([]);
    expect(memory.get(TOKEN_KEY)).toBe('stored.token');
    expect(screen.getByTestId('delete-account-confirm')).toBeDisabled();
  });

  it('would refuse another account also if the server did not, and gives its session up', async () => {
    const id = '0193f0a0-0000-7000-8000-0000000000ff';
    google.mockResolvedValue({ ...authSession({ ...GOOGLE_ONLY, id }), token: 'other.token' });
    await renderSheet();
    await fireEvent.press(screen.getByTestId('delete-account-google'));
    await waitFor(() => {
      expect(screen.getByTestId('delete-account-error')).toHaveTextContent(
        'Vyberte stejný Google účet, kterým jste přihlášeni.',
      );
    });
    expect(tokenOf('POST /auth/logout')).toBe('Bearer other.token');
    expect(memory.get(TOKEN_KEY)).toBe('stored.token');
    expect(screen.getByTestId('delete-account-confirm')).toBeDisabled();
  });

  it('asks again when the sign-in is not fresh any more, and says nothing when the browser is closed', async () => {
    answers['DELETE /me'] = [() => apiError(403, 'reauth_required')];
    google
      .mockResolvedValueOnce({ ...authSession(GOOGLE_ONLY), token: 'fresh.token' })
      .mockResolvedValue(null);
    await renderSheet();
    await fireEvent.press(screen.getByTestId('delete-account-google'));
    await waitFor(() => {
      expect(screen.queryByTestId('delete-account-google')).toBeNull();
    });
    await fireEvent.press(screen.getByTestId('delete-account-confirm'));
    await waitFor(() => {
      expect(screen.getByTestId('delete-account-google')).toBeOnTheScreen();
    });
    expect(screen.getByTestId('delete-account-error')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('delete-account-google'));
    await waitFor(() => {
      expect(screen.queryByTestId('delete-account-error')).toBeNull();
    });
  });
});
