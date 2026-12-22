import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { installFetch, json, type FetchMock } from '../test/api';
import { listingCard, listingDetail, listingPage } from '../test/listings';

let fetchMock: FetchMock;

beforeEach(() => {
  fetchMock = installFetch();
  fetchMock.mockImplementation((input) => {
    const { pathname } = new URL(input as string);
    if (pathname.endsWith('/listings')) return Promise.resolve(json(200, listingPage([listingCard(1)])));
    return Promise.resolve(json(200, listingDetail()));
  });
});
afterEach(() => {
  fetchMock.mockReset();
});

describe('catalogue routes with the real layouts', () => {
  it('leads from the grid to the detail, its photos and back', async () => {
    const { id } = listingDetail();
    const app = await renderRouter('./app', { initialUrl: '/' });
    await waitFor(() => {
      expect(screen.getByTestId(`listing-${id}`)).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByTestId(`listing-${id}`));
    await waitFor(() => {
      expect(screen.getByTestId('buyer-bar')).toBeOnTheScreen();
    });
    expect(app.getPathname()).toBe(`/listing/${id}`);
    await fireEvent.press(screen.getByTestId('gallery-0'));
    expect(app.getPathname()).toBe(`/listing/${id}/photos`);
    await fireEvent.press(screen.getByTestId('photos-close'));
    expect(app.getPathname()).toBe(`/listing/${id}`);
    await fireEvent.press(screen.getByTestId('detail-back'));
    expect(app.getPathname()).toBe('/');
    await act(() => Promise.resolve());
  });

  it.each(['/filter', '/sort', '/saved-filters', '/ai-info'] as const)('has the sheet %s', async (path) => {
    const app = await renderRouter('./app', { initialUrl: '/' });
    await act(() => {
      router.push(path);
    });
    expect(app.getPathname()).toBe(path);
    expect(screen.queryByText(/Unmatched/)).toBeNull();
  });
});
