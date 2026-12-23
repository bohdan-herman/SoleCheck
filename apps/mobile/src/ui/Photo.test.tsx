import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { screen, waitFor } from '@testing-library/react-native';
import { resetMock } from '../../__mocks__/expo-secure-store';
import { saveToken } from '../auth/token-store';
import { API_BASE, installFetch, json, ME, type FetchMock } from '../test/api';
import { renderWithProviders } from '../test/render';
import { Photo } from './Photo';

const OURS = `${API_BASE}/api/v1/media/listings%2Fx.jpg`;

let fetchMock: FetchMock;

beforeEach(async () => {
  resetMock();
  fetchMock = installFetch();
  fetchMock.mockImplementation(() => Promise.resolve(json(200, ME)));
  await saveToken('token-1');
});
afterEach(() => {
  jest.clearAllMocks();
});

const propsOf = (testID: string) => JSON.stringify(screen.getByTestId(`${testID}-image`).props);

describe('Photo', () => {
  it('uses the session for a private photo, but neither for a public one nor on another host', async () => {
    const foreign = `${API_BASE}.evil.test/api/v1/media/x.jpg`;
    await renderWithProviders(
      <>
        <Photo uri={OURS} aspectRatio={1} isPrivate testID="private" />
        <Photo uri={OURS} aspectRatio={1} testID="public" />
        <Photo uri={foreign} aspectRatio={1} isPrivate testID="foreign" />
      </>,
    );
    await waitFor(() => {
      expect(propsOf('private')).toContain('Bearer token-1');
    });
    expect(propsOf('public')).not.toContain('token-1');
    expect(propsOf('foreign')).not.toContain('token-1');
  });
});
