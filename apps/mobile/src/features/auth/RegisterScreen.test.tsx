import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { apiError, authSession, bodyOf, installFetch, json, type FetchMock } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { RegisterScreen } from './RegisterScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let fetchMock: FetchMock;

beforeEach(() => {
  resetMock();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
});
afterEach(() => {
  fetchMock.mockReset();
});

async function fill(password = 'Modre-Tenisky-42') {
  await renderWithProviders(<RegisterScreen />);
  await fireEvent.changeText(screen.getByTestId('register-name'), 'Jana Nováková');
  await fireEvent.changeText(screen.getByTestId('register-email'), 'jana@example.test');
  await fireEvent.changeText(screen.getByTestId('register-password'), password);
}

describe('A2 Registrace', () => {
  it('requires 10 characters (shared schema) without calling the server', async () => {
    await fill('kratke');
    expect(screen.getByText('Alespoň 10 znaků')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('register-submit'));
    expect(screen.getByText('Heslo musí mít alespoň 10 znaků.')).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('registers with the terms accepted and continues to A3', async () => {
    fetchMock.mockResolvedValue(json(201, authSession({ emailVerified: false })));
    await fill();
    await fireEvent.press(screen.getByTestId('register-submit'));
    await waitFor(() => {
      expect(mockRouter.replace).toHaveBeenCalledWith('/auth/verify');
    });
    expect(bodyOf(fetchMock)).toEqual({
      name: 'Jana Nováková',
      email: 'jana@example.test',
      password: 'Modre-Tenisky-42',
      acceptTerms: true,
    });
    expect(memory.get('solecheck.session-token')).toBe('session-token.signature');
  });

  it('shows email_taken under the e-mail with a way to sign in', async () => {
    fetchMock.mockResolvedValue(apiError(409, 'email_taken'));
    await fill();
    await fireEvent.press(screen.getByTestId('register-submit'));
    await waitFor(() => {
      expect(screen.getByText('Účet s tímto e-mailem už existuje.')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId('register-sign-in'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/auth');
  });

  it('shows weak_password under the password', async () => {
    fetchMock.mockResolvedValue(apiError(422, 'weak_password'));
    await fill('qwertyuiop');
    await fireEvent.press(screen.getByTestId('register-submit'));
    await waitFor(() => {
      expect(screen.getByText('Toto heslo je příliš běžné. Zvolte jiné.')).toBeOnTheScreen();
    });
  });

  it('links the placeholder terms', async () => {
    await renderWithProviders(<RegisterScreen />);
    await fireEvent.press(screen.getByText('Obchodními podmínkami'));
    expect(mockRouter.push).toHaveBeenCalledWith('/legal/terms');
  });
});
