import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Me } from '@solecheck/contracts';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { apiError, bodyOf, installFetch, json, ME, noContent, urlOf, type FetchMock } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { ChangePasswordScreen } from './ChangePasswordScreen';
import { ProfileScreen } from './ProfileScreen';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let fetchMock: FetchMock;

beforeEach(() => {
  resetMock();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
  memory.set('solecheck.session-token', 'stored.token');
});
afterEach(() => {
  fetchMock.mockReset();
});

async function renderProfile(user: Me = { ...ME, phone: '+420777123456' }) {
  fetchMock.mockResolvedValueOnce(json(200, user));
  await renderWithProviders(<ProfileScreen />);
  await waitFor(() => {
    expect(screen.getByTestId('profile-name')).toBeOnTheScreen();
  });
}

describe('U9 Osobní údaje', () => {
  it('shows the e-mail read-only, the sign-in methods and the phone without +420', async () => {
    await renderProfile({ ...ME, phone: '+420777123456', providers: ['credential', 'google'] });
    expect(screen.getByTestId('profile-email')).toHaveTextContent('jana@example.test');
    expect(screen.getByText('E-mail nelze změnit')).toBeOnTheScreen();
    expect(screen.getByTestId('profile-providers')).toHaveTextContent('E-mail a heslo / Google');
    expect(screen.getByTestId('profile-phone').props.value).toBe('777 123 456');
    // Nothing changed: no «Uložit».
    expect(screen.queryByTestId('profile-save')).toBeNull();
  });

  it('accepts «777 123 456», adds +420 and sends only what changed', async () => {
    await renderProfile({ ...ME, phone: null });
    fetchMock.mockResolvedValueOnce(json(200, { ...ME, phone: '+420605111222' }));
    await fireEvent.changeText(screen.getByTestId('profile-phone'), '605 111 222');
    await fireEvent.press(screen.getByTestId('profile-save'));
    await waitFor(() => {
      expect(mockRouter.back).toHaveBeenCalled();
    });
    expect(urlOf(fetchMock, 1)).toBe('https://api.example.test/api/v1/me');
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('PATCH');
    expect(bodyOf(fetchMock, 1)).toEqual({ phone: '+420605111222' });
    expect(screen.getByTestId('toast')).toHaveTextContent('Změny uloženy');
  });

  it('clears the phone with an empty field', async () => {
    await renderProfile();
    fetchMock.mockResolvedValueOnce(json(200, ME));
    await fireEvent.changeText(screen.getByTestId('profile-phone'), '');
    await fireEvent.press(screen.getByTestId('profile-save'));
    await waitFor(() => {
      expect(bodyOf(fetchMock, 1)).toEqual({ phone: null });
    });
  });

  it('rejects what is not a phone number without calling the server', async () => {
    await renderProfile();
    await fireEvent.changeText(screen.getByTestId('profile-phone'), '12 34');
    await fireEvent.press(screen.getByTestId('profile-save'));
    expect(screen.getByText('Zadejte platné telefonní číslo, např. 777 123 456.')).toBeOnTheScreen();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('offers «Změna hesla» only to accounts with a password', async () => {
    await renderProfile({ ...ME, hasPassword: false, providers: ['google'] });
    expect(screen.queryByTestId('profile-password')).toBeNull();
  });
});

describe('U9a Změna hesla', () => {
  async function renderPassword() {
    fetchMock.mockResolvedValueOnce(json(200, ME));
    await renderWithProviders(<ChangePasswordScreen />);
    await waitFor(() => {
      expect(screen.getByTestId('password-current')).toBeOnTheScreen();
    });
    await fireEvent.changeText(screen.getByTestId('password-current'), 'Stare-Heslo-1');
    await fireEvent.changeText(screen.getByTestId('password-new'), 'Nove-Heslo-Na-Kole-7');
  }

  it('changes the password and tells that other devices were signed out', async () => {
    await renderPassword();
    fetchMock.mockResolvedValueOnce(noContent());
    await fireEvent.press(screen.getByTestId('password-submit'));
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent(
        'Heslo změněno. Ostatní zařízení jsme odhlásili.',
      );
    });
    expect(bodyOf(fetchMock, 1)).toEqual({
      currentPassword: 'Stare-Heslo-1',
      newPassword: 'Nove-Heslo-Na-Kole-7',
    });
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('shows a wrong current password and a common new one under their fields', async () => {
    await renderPassword();
    fetchMock.mockResolvedValueOnce(apiError(422, 'invalid_credentials'));
    await fireEvent.press(screen.getByTestId('password-submit'));
    await waitFor(() => {
      expect(screen.getByText('Nesprávné heslo.')).toBeOnTheScreen();
    });
    fetchMock.mockResolvedValueOnce(apiError(422, 'weak_password'));
    await fireEvent.press(screen.getByTestId('password-submit'));
    await waitFor(() => {
      expect(screen.getByText('Toto heslo je příliš běžné. Zvolte jiné.')).toBeOnTheScreen();
    });
  });
});
