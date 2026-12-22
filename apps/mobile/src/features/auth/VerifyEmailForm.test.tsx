import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { memory, resetMock } from '../../../__mocks__/expo-secure-store';
import { setPendingIntent, takePendingIntent } from '../../auth/pending-intent';
import { apiError, installFetch, json, ME, noContent, urlOf, type FetchMock } from '../../test/api';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { VerifyEmailForm } from './VerifyEmailForm';

let mockRouter: MockRouter;
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));

let fetchMock: FetchMock;
const UNVERIFIED = { ...ME, emailVerified: false };

beforeEach(() => {
  resetMock();
  takePendingIntent();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
  memory.set('solecheck.session-token', 'stored.token');
});
afterEach(() => {
  fetchMock.mockReset();
  jest.useRealTimers();
});

/** Signed in as an unverified user: the first fetch is GET /me at start. */
async function renderForm(mode: 'screen' | 'gate') {
  fetchMock.mockResolvedValueOnce(json(200, UNVERIFIED));
  await renderWithProviders(<VerifyEmailForm mode={mode} />);
  await waitFor(() => {
    expect(screen.getByText(/jana@example\.test/)).toBeOnTheScreen();
  });
}

describe('A3 / A6 e-mail code', () => {
  it('confirms the code typed or pasted in one go and runs the pending action', async () => {
    setPendingIntent({ reason: 'chat', href: '/chat/new' });
    await renderForm('gate');
    fetchMock.mockResolvedValueOnce(json(200, ME));
    await fireEvent.changeText(screen.getByTestId('verify-code'), '12 34 56');
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith('/chat/new');
    });
    expect(urlOf(fetchMock, 1)).toContain('/auth/email/verify/confirm');
  });

  it.each([
    ['invalid_code', 'Kód není správný.'],
    ['code_expired', 'Platnost kódu vypršela. Pošlete si nový.'],
    ['too_many_attempts', 'Příliš mnoho pokusů. Pošlete si nový kód.'],
  ])('shows %s under the cells', async (code, text) => {
    await renderForm('gate');
    fetchMock.mockResolvedValueOnce(apiError(422, code));
    await fireEvent.changeText(screen.getByTestId('verify-code'), '123456');
    await waitFor(() => {
      expect(screen.getByTestId('verify-code-error')).toHaveTextContent(text);
    });
  });

  it('lets A3 resend only after 60 s, and shows the mail limit', async () => {
    jest.useFakeTimers();
    await renderForm('screen');
    expect(screen.getByTestId('verify-resend')).toHaveTextContent('Poslat znovu za 1:00');
    expect(screen.getByTestId('verify-resend')).toBeDisabled();
    await act(async () => {
      await jest.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByTestId('verify-resend')).toHaveTextContent('Poslat kód znovu');
    fetchMock.mockResolvedValueOnce(apiError(429, 'rate_limited', { 'retry-after': '900' }));
    await fireEvent.press(screen.getByTestId('verify-resend'));
    await waitFor(() => {
      expect(screen.getByTestId('verify-error')).toHaveTextContent('Další kód můžete poslat za 15 min.');
    });
  });

  it('promises no code in A6 until one is sent, then reads like A3', async () => {
    await renderForm('gate');
    expect(screen.getByText(/Nemáte ho, nebo už neplatí\? Pošlete si nový\./)).toBeOnTheScreen();
    expect(screen.queryByText(/Poslali jsme/)).toBeNull();
    expect(screen.getByTestId('verify-resend')).toHaveTextContent('Poslat kód');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockResolvedValueOnce(noContent(202));
    await fireEvent.press(screen.getByTestId('verify-resend'));
    await waitFor(() => {
      expect(
        screen.getByText(/Poslali jsme 6místný kód na jana@example\.test\. Platí 15 minut\./),
      ).toBeOnTheScreen();
    });
    expect(urlOf(fetchMock, 1)).toContain('/auth/email/verify/request');
    expect(screen.getByTestId('verify-resend')).toHaveTextContent('Poslat znovu za 1:00');
    expect(screen.queryByTestId('verify-later')).toBeNull();
  });

  it('lets A3 skip verification («Ověřím později»)', async () => {
    setPendingIntent({ reason: 'sell', href: '/sell/model' });
    await renderForm('screen');
    await fireEvent.press(screen.getByTestId('verify-later'));
    expect(mockRouter.dismissAll).toHaveBeenCalled();
    expect(takePendingIntent()).toBeNull();
  });
});
