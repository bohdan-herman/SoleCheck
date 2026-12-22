import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { apiError, bodyOf, installFetch, noContent, urlOf, type FetchMock } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { ResetPasswordScreen } from './ResetPasswordScreen';

let mockRouter: MockRouter;
let mockParams: { email?: string };
const MockText = Text;
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  Redirect: ({ href }: { href: string }) => <MockText testID="redirect">{href}</MockText>,
}));

let fetchMock: FetchMock;

beforeEach(() => {
  resetMock();
  mockRouter = createMockRouter();
  mockParams = { email: 'jana@example.test' };
  fetchMock = installFetch();
  jest.useFakeTimers();
});
afterEach(() => {
  fetchMock.mockReset();
  jest.useRealTimers();
});

describe('A5 Nové heslo', () => {
  it('sends another code to the same address, but only after a minute', async () => {
    await renderWithProviders(<ResetPasswordScreen />);
    expect(
      screen.getByText('Zadejte kód, který přišel na jana@example.test, a zvolte nové heslo.'),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('reset-resend')).toBeDisabled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByTestId('reset-resend')).toHaveTextContent('Poslat kód znovu');

    fetchMock.mockResolvedValueOnce(noContent(202));
    await fireEvent.changeText(screen.getByTestId('reset-code'), '1234');
    await fireEvent.press(screen.getByTestId('reset-resend'));
    await waitFor(() => {
      expect(screen.getByTestId('reset-resend')).toHaveTextContent('Poslat znovu za 1:00');
    });
    expect(urlOf(fetchMock)).toContain('/auth/password/forgot');
    expect(bodyOf(fetchMock)).toEqual({ email: 'jana@example.test' });
    expect(screen.getByTestId('reset-code').props.value).toBe('');
  });

  it('shows the mail limit and waits as long as the server says', async () => {
    await renderWithProviders(<ResetPasswordScreen />);
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    fetchMock.mockResolvedValueOnce(apiError(429, 'rate_limited', { 'retry-after': '600' }));
    await fireEvent.press(screen.getByTestId('reset-resend'));
    await waitFor(() => {
      expect(screen.getByTestId('reset-error')).toHaveTextContent('Další kód můžete poslat za 10 min.');
    });
    expect(screen.getByTestId('reset-resend')).toHaveTextContent('Poslat znovu za 10:00');
  });

  it('goes to A4 when opened without an address', async () => {
    mockParams = {};
    await renderWithProviders(<ResetPasswordScreen />);
    expect(screen.getByTestId('redirect')).toHaveTextContent('/auth/forgot');
  });
});
