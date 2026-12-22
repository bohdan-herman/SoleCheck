import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { screen, waitFor } from '@testing-library/react-native';
import { memory, resetMock } from '../../__mocks__/expo-secure-store';
import { apiError, installFetch, type FetchMock } from '../test/api';
import { renderWithProviders } from '../test/render';
import { createMockRouter, type MockRouter } from '../test/router';
import { SessionExpiryNotice } from './SessionExpiryNotice';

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

describe('expired session (design.md § 5, § 6.9)', () => {
  it('drops the token and opens A1 with «Přihlášení vypršelo»', async () => {
    memory.set('solecheck.session-token', 'revoked.token');
    fetchMock.mockResolvedValue(apiError(401, 'unauthenticated'));
    await renderWithProviders(<SessionExpiryNotice />);
    await waitFor(() => {
      expect(mockRouter.push).toHaveBeenCalledWith('/auth');
    });
    expect(screen.getByTestId('toast')).toHaveTextContent('Přihlášení vypršelo. Přihlaste se znovu.');
    expect(memory.size).toBe(0);
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
  });
});
