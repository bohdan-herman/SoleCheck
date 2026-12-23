import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AiCheck, ListingDetail } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { installFetch, type FetchMock } from '../../test/api';
import { AI_CARD, listingDetail } from '../../test/listings';
import { renderWithProviders } from '../../test/render';
import { createMockRouter, type MockRouter } from '../../test/router';
import { aiCheck, pressAlert, sellingServer, spyOnAlert } from '../../test/selling';
import { ResultScreen } from './ResultScreen';
import { POLL_MS } from './useCheckResult';

let mockRouter: MockRouter;
const mockRedirect = jest.fn();
jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  Redirect: ({ href }: { href: string }) => {
    mockRedirect(href);
    return null;
  },
}));

let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;
const { id } = listingDetail();

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  mockRouter = createMockRouter();
  fetchMock = installFetch();
  alert = spyOnAlert();
  await saveToken('token-1');
});
afterEach(() => {
  jest.useRealTimers();
  fetchMock.mockReset();
});

const appears = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });

function checkingListing(check: Partial<AiCheck>, listing: Partial<ListingDetail> = {}): ListingDetail {
  return listingDetail({
    status: 'checking',
    isOwn: true,
    aiCard: null,
    publishedAt: null,
    latestAiCheck: aiCheck(check),
    ...listing,
  });
}
async function renderResult(listing: ListingDetail, testID: string) {
  const api = sellingServer(fetchMock, listing);
  await renderWithProviders(<ResultScreen listingId={id} />);
  await appears(testID);
  return api;
}
const ANGLE_CHECKS: AiCheck['angleChecks'] = [
  { angle: 'side', status: 'ok', noteCs: null },
  { angle: 'sole', status: 'warn', noteCs: 'méně ostrá' },
];

describe('P5 Výsledek kontroly', () => {
  it('waits in the queue, where the sending can still be taken back', async () => {
    const api = await renderResult(checkingListing({ status: 'queued' }), 'result-waiting');
    expect(screen.getByText('Kontrolujeme vaše fotky')).toBeOnTheScreen();
    expect(screen.getByLabelText('Čeká ve frontě, probíhá')).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId('unsubmit'));
    expect(api.sent('POST')).toEqual([]);
    await act(async () => {
      pressAlert(alert, 'Zrušit odeslání');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(mockRouter.replace).toHaveBeenCalledWith({
        pathname: '/sell/photos',
        params: { listingId: id },
      });
    });
    expect(api.sent('POST')).toEqual([`POST /listings/${id}/unsubmit`]);
  });

  it('says when the check has just started and cannot be taken back', async () => {
    const api = await renderResult(checkingListing({ status: 'queued' }), 'result-waiting');
    api.refuse('POST /unsubmit', { status: 409, code: 'invalid_state' });
    await fireEvent.press(screen.getByTestId('unsubmit'));
    api.server.listing = checkingListing({ status: 'running', attempts: 1 });
    await act(async () => {
      pressAlert(alert, 'Zrušit odeslání');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent('Kontrola už začala, odeslání nelze zrušit.');
    });
    expect(screen.getByLabelText('AI analyzuje pravost a stav, probíhá')).toBeOnTheScreen();
    expect(screen.queryByTestId('unsubmit')).toBeNull();
  });

  it('says when it takes longer', async () => {
    await renderResult(checkingListing({ status: 'running', attempts: 2 }), 'result-waiting');
    expect(screen.getByText('Kontrola se zdržela, zkusíme to znovu automaticky.')).toBeOnTheScreen();
  });

  it('asks every 5 s and shows the published listing with its card', async () => {
    jest.useFakeTimers();
    const api = await renderResult(checkingListing({ status: 'running', attempts: 1 }), 'result-waiting');
    const asked = () => api.sent(`GET /listings/${id}/ai-checks`).length;
    const before = asked();
    api.server.listing = listingDetail({
      isOwn: true,
      latestAiCheck: aiCheck({ status: 'completed', attempts: 1, angleChecks: ANGLE_CHECKS }),
    });
    await act(() => jest.advanceTimersByTimeAsync(POLL_MS));
    expect(asked()).toBe(before + 1);
    await appears('result-published');
    expect(screen.getByText('Inzerát je zveřejněn')).toBeOnTheScreen();
    expect(screen.getByLabelText('AI odhad pravosti 97 procent')).toBeOnTheScreen();
    expect(screen.getByLabelText('Fotka Podrážka, hůře čitelná, méně ostrá')).toBeOnTheScreen();
    // The result is final: nothing more to ask for.
    await act(() => jest.advanceTimersByTimeAsync(4 * POLL_MS));
    expect(asked()).toBe(before + 1);

    await fireEvent.press(screen.getByTestId('show-listing'));
    expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: '/listing/[id]', params: { id } });
  });

  it('shows neither numbers nor a reason while a person has to look at it', async () => {
    // Even if the server told more than it should, the screen would not.
    const told = { authenticityPct: 41.5, conditionScore: 3, reviewReason: 'fake' } as const;
    await renderResult(
      checkingListing({ status: 'needs_review', attempts: 1, ...told }, { aiCard: AI_CARD }),
      'result-review',
    );
    expect(screen.getByText('Čeká na ruční kontrolu')).toBeOnTheScreen();
    expect(screen.getByTestId('sell-result')).not.toHaveTextContent(/41|97|%|\/ 10|padělek|fake|pravost/i);
    expect(screen.queryByTestId('ai-card')).toBeNull();
  });

  it('shows a manual approval without a result of the AI', async () => {
    const check = aiCheck({ status: 'reviewed', reviewedByHuman: true });
    await renderResult(
      listingDetail({ isOwn: true, aiCard: null, latestAiCheck: check }),
      'result-published',
    );
    expect(screen.getByTestId('manual-check-card')).toBeOnTheScreen();
    expect(screen.getByText('Ověřeno ručně')).toBeOnTheScreen();
  });

  describe('a rejected listing', () => {
    const rejected = checkingListing(
      { status: 'reviewed', reviewNote: 'Štítek není čitelný.' },
      { status: 'rejected' },
    );

    it('gives the reason and goes back to the photos', async () => {
      const api = await renderResult(rejected, 'result-rejected');
      expect(screen.getByText('Inzerát neprošel kontrolou')).toBeOnTheScreen();
      expect(screen.getByText('Důvod: Štítek není čitelný.')).toBeOnTheScreen();
      await fireEvent.press(screen.getByTestId('retry-listing'));
      await waitFor(() => {
        expect(mockRouter.replace).toHaveBeenCalledWith({
          pathname: '/sell/photos',
          params: { listingId: id },
        });
      });
      expect(api.sent('POST')).toEqual([`POST /listings/${id}/reopen`]);
      expect(mockRedirect).not.toHaveBeenCalled();
    });

    it('is deleted after a confirmation', async () => {
      const api = await renderResult(rejected, 'result-rejected');
      await fireEvent.press(screen.getByTestId('delete-listing'));
      expect(alert).toHaveBeenCalledWith('Smazat inzerát?', 'Tuto akci nelze vrátit.', expect.anything());
      await act(async () => {
        pressAlert(alert, 'Smazat');
        await Promise.resolve();
      });
      await waitFor(() => {
        expect(mockRouter.dismissTo).toHaveBeenCalled();
      });
      expect(api.sent('DELETE')).toHaveLength(1);
    });
  });

  it('leaves when the listing was taken back meanwhile', async () => {
    sellingServer(fetchMock, checkingListing({ status: 'failed' }, { status: 'withdrawn' }));
    await renderWithProviders(<ResultScreen listingId={id} />);
    await waitFor(() => {
      expect(mockRedirect).toHaveBeenCalled();
    });
  });
});
