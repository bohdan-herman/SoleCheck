import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { router } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { adminServer, badgesOf, QUEUES, review } from '../../test/admin';
import { apiError, installFetch, json, ME, type FetchMock } from '../../test/api';
import { menuItems, pressAlert, pressMenu, spyOnAlert, spyOnMenu } from '../../test/selling';
import { exactPercent, waitingFor } from './labels';

/** AD0–AD2 through the real routes: where a decision leads is a part of it. */
let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;
let menu: ReturnType<typeof spyOnMenu>;

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  fetchMock = installFetch();
  alert = spyOnAlert();
  menu = spyOnMenu();
  await saveToken('token-1');
});
afterEach(async () => {
  await act(() => Promise.resolve());
  fetchMock.mockReset();
});

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const shows = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });
const toastSays = (text: string) =>
  waitFor(() => {
    expect(screen.getByTestId('toast')).toHaveTextContent(text);
  });
const confirm = (label: string) =>
  act(async () => {
    pressAlert(alert, label);
    await Promise.resolve();
  });
const choose = (label: string) =>
  act(() => {
    pressMenu(menu, label);
  });

const FIRST = review(1);
const SECOND = review(2);
const rowOf = ({ aiCheck: { id } }: typeof FIRST) => `review-${id}`;

/** The queue, with the first check open over it. */
async function openFirst(queue = [FIRST, SECOND]) {
  const api = adminServer(fetchMock, queue);
  const app = await renderRouter('./app', { initialUrl: '/admin/reviews' });
  await shows(rowOf(queue[0] ?? FIRST));
  await press(rowOf(queue[0] ?? FIRST));
  await shows('review');
  return { ...api, app };
}

describe('AD0 and AD1', () => {
  it('lead from the account to the queue', async () => {
    adminServer(fetchMock, [FIRST]);
    const app = await renderRouter('./app', { initialUrl: '/account' });
    await shows('account-admin');
    await press('account-admin');
    await shows('admin-reviews');
    await press('admin-reviews');
    await shows(rowOf(FIRST));
    expect(app.getPathname()).toBe('/admin/reviews');
    expect(screen.getByText('AI: pravost 84 % · stav 7/10')).toBeOnTheScreen();
    expect(screen.getByText('Nízký odhad pravosti')).toBeOnTheScreen();
    expect(screen.getByText('EU 43 · 5\u00a0890\u00a0Kč · čeká 3 h')).toBeOnTheScreen();
  });

  it('count what waits, and have nothing to say about the tiles without a count', async () => {
    adminServer(fetchMock, []);
    await renderRouter('./app', { initialUrl: '/admin' });
    await waitFor(() => {
      expect(screen.getByLabelText('Ruční kontrola, 4')).toBeOnTheScreen();
    });
    for (const label of [
      'Nahlášené zprávy, 2',
      'Výplaty, Vše vyřízeno',
      'Objednávky',
      'Uživatelé',
      'Katalog modelů, 1\u00a0052',
    ]) {
      expect(screen.getByLabelText(label)).toBeOnTheScreen();
    }
    expect(screen.queryByTestId('admin-mismatches')).toBeNull();
  });

  it('explain the badge of the tab when the nightly check of the wallets has found something', async () => {
    const { server } = adminServer(fetchMock, []);
    server.badges = () => json(200, badgesOf({ ...QUEUES, ledgerMismatches: 3 }));
    await renderRouter('./app', { initialUrl: '/admin' });
    await shows('admin-mismatches');
    expect(screen.getByTestId('admin-mismatches')).toHaveTextContent('Nesrovnalosti v peněženkách: 3');
  });

  it('lead on without the counts, which can be asked for again', async () => {
    const { server } = adminServer(fetchMock, [FIRST]);
    const { badges } = server;
    server.badges = () => apiError(500, 'internal_error');
    const app = await renderRouter('./app', { initialUrl: '/admin' });
    await shows('admin-counts-error');
    expect(screen.queryByText('Vše vyřízeno')).toBeNull();
    server.badges = badges;
    await fireEvent.press(screen.getByText('Zkusit znovu'));
    await waitFor(() => {
      expect(screen.getByLabelText('Ruční kontrola, 4')).toBeOnTheScreen();
    });
    expect(screen.queryByTestId('admin-counts-error')).toBeNull();
    await press('admin-reviews');
    await shows(rowOf(FIRST));
    expect(app.getPathname()).toBe('/admin/reviews');
  });

  it('say when nothing waits', async () => {
    adminServer(fetchMock, []);
    await renderRouter('./app', { initialUrl: '/admin/reviews' });
    await shows('reviews-empty');
  });

  it.each(['/admin', '/admin/reviews'])('are closed to anybody else: %s', async (initialUrl) => {
    const { decisions } = adminServer(fetchMock, [FIRST], ME);
    const app = await renderRouter('./app', { initialUrl });
    await waitFor(() => {
      expect(app.getPathname()).toBe('/account');
    });
    await toastSays('Na tuto stránku nemáte přístup');
    expect(screen.queryByTestId('account-admin')).toBeNull();
    const asked = fetchMock.mock.calls.map(([input]) => input as string);
    expect(asked.filter((url) => url.includes('/admin/'))).toEqual([]);
    expect(decisions).toEqual([]);
  });
});

describe('AD2', () => {
  it('shows what the AI and the catalogue say', async () => {
    const check = {
      labelSkuRead: 'XX1111-222',
      verdict: 'fake',
      rawOutput: { verdict: 'fake', tajne: 1 },
    } as const;
    await openFirst([review(1, check)]);
    expect(screen.getByLabelText('AI odhad pravosti 84,25 procent')).toBeOnTheScreen();
    expect(screen.getByText('AI: padělek?')).toBeOnTheScreen();
    expect(screen.getByText('SKU na štítku: XX1111-222')).toBeOnTheScreen();
    expect(screen.getByText('SKU nesouhlasí')).toBeOnTheScreen();
    expect(screen.getByText('mock-p1 · 3,4 s')).toBeOnTheScreen();
    expect(screen.getByTestId('seller-stats')).toHaveTextContent('Petr Svoboda · inzerátů 5, zamítnutých 1');
    expect(screen.queryByText(/tajne/)).toBeNull();
    await press('raw-output');
    expect(screen.getByText(/tajne/)).toBeOnTheScreen();
  });

  it('shows every preview next to its photo, both of them whole', async () => {
    await openFirst();
    const { photos } = FIRST.listing;
    expect(photos).toHaveLength(6);
    for (const { angle, url, thumbUrl } of photos) {
      for (const [testID, uri] of [
        [`photo-${angle}-image`, url],
        [`preview-${angle}-image`, thumbUrl],
      ] as const) {
        const { props } = screen.getByTestId(testID);
        expect(JSON.stringify(props)).toContain(uri);
        expect(props.contentFit).toBe('contain');
      }
    }
    expect(screen.getAllByText('Náhled')).toHaveLength(6);
  });

  it('takes the same SKU written otherwise for the same', async () => {
    await openFirst();
    expect(screen.queryByText('SKU nesouhlasí')).toBeNull();
  });

  it('approves without corrections and opens the next check', async () => {
    const { decisions, app } = await openFirst();
    await press('approve');
    expect(decisions).toEqual([]);
    await confirm('Schválit');
    await waitFor(() => {
      expect(app.getPathname()).toBe(`/admin/reviews/${SECOND.aiCheck.id}`);
    });
    expect(decisions).toMatchObject([{ id: FIRST.aiCheck.id, body: { decision: 'approve' } }]);
    await toastSays('Inzerát je zveřejněný.');
    // «Back» leads to the queue, not to what is already decided.
    await act(() => {
      router.back();
    });
    expect(app.getPathname()).toBe('/admin/reviews');
    await waitFor(() => {
      expect(screen.queryByTestId(rowOf(FIRST))).toBeNull();
    });
  });

  it('sends the corrected numbers and defects', async () => {
    const { decisions, app } = await openFirst([
      review(1, {
        defects: [{ code: 'heel_wear', labelCs: 'Opotřebená pata', angle: 'heel', severity: 'major' }],
      }),
    ]);
    await press('open-edits');
    await fireEvent(screen.getByTestId('edit-pct-plus'), 'longPress');
    await press('edit-score-minus');
    await press('edit-defect-0');
    await choose('Odebrat vadu');
    await press('add-defect');
    expect(menuItems(menu)).toHaveLength(12);
    await act(() => {
      pressMenu(menu, menuItems(menu)[0] ?? '');
    });
    await choose('Podrážka');
    await choose('střední');
    await press('approve');
    await confirm('Schválit');
    await waitFor(() => {
      expect(app.getPathname()).toBe('/admin/reviews');
    });
    expect(decisions[0]?.body).toMatchObject({
      decision: 'approve',
      authenticityPct: 94,
      conditionScore: 6,
      defects: [{ angle: 'sole', severity: 'moderate' }],
    });
    await shows('reviews-empty');
  });

  it('rejects only with a reason, which never speaks of a fake', async () => {
    const { decisions, app } = await openFirst([FIRST]);
    await press('reject');
    await shows('reject-sheet');
    expect(screen.queryByText(/padělek/i)).toBeNull();
    expect(screen.getByTestId('reject-confirm')).toBeDisabled();
    await press('reason-Nečitelný štítek');
    await fireEvent.changeText(screen.getByTestId('reject-note'), 'Nečitelný štítek. Vyfoťte ho zblízka.');
    await press('reject-confirm');
    await waitFor(() => {
      expect(app.getPathname()).toBe('/admin/reviews');
    });
    expect(decisions).toMatchObject([
      { body: { decision: 'reject', note: 'Nečitelný štítek. Vyfoťte ho zblízka.' } },
    ]);
  });

  it('keeps the key of a decision whose answer was lost, and makes a new one for another', async () => {
    const { server, decisions } = await openFirst();
    server.answer = () => Promise.reject(new TypeError('Network request failed'));
    await press('approve');
    await confirm('Schválit');
    await waitFor(() => {
      expect(screen.getByTestId('approve')).toBeEnabled();
    });
    server.answer = () => apiError(500, 'internal_error');
    await press('approve');
    await confirm('Schválit');
    await waitFor(() => {
      expect(decisions).toHaveLength(2);
    });
    expect(decisions[1]?.key).toBe(decisions[0]?.key);
    expect(decisions[0]?.key).toMatch(/^[0-9a-f-]{36}$/);
    await waitFor(() => {
      expect(screen.getByTestId('approve')).toBeEnabled();
    });
    await press('open-edits');
    await press('edit-score-plus');
    await press('approve');
    await confirm('Schválit');
    await waitFor(() => {
      expect(decisions).toHaveLength(3);
    });
    expect(decisions[2]?.key).not.toBe(decisions[0]?.key);
  });

  it('goes back to a fresh queue when another admin was faster', async () => {
    const { server, app } = await openFirst();
    server.answer = () => {
      server.queue = [SECOND];
      return apiError(409, 'invalid_state');
    };
    await press('approve');
    await confirm('Schválit');
    await toastSays('Tuto kontrolu už vyřídil jiný administrátor.');
    await waitFor(() => {
      expect(app.getPathname()).toBe('/admin/reviews');
    });
    await waitFor(() => {
      expect(screen.queryByTestId(rowOf(FIRST))).toBeNull();
    });
    expect(screen.getByTestId(rowOf(SECOND))).toBeOnTheScreen();
  });

  it('offers no decision about a check that is closed', async () => {
    const closed = review(1, { status: 'reviewed' });
    adminServer(fetchMock, [closed]);
    await renderRouter('./app', { initialUrl: `/admin/reviews/${closed.aiCheck.id}` });
    await shows('review-closed');
    expect(screen.queryByTestId('approve')).toBeNull();
  });
});

describe('words of the queue', () => {
  const now = new Date('2026-12-23T12:00:00Z');
  it.each([
    ['2026-12-23T11:59:30Z', 'čeká 0 min'],
    ['2026-12-23T11:01:00Z', 'čeká 59 min'],
    ['2026-12-23T11:00:00Z', 'čeká 1 h'],
    ['2026-12-21T12:00:01Z', 'čeká 47 h'],
    ['2026-12-21T12:00:00Z', 'čeká 2 d'],
    ['2026-12-24T12:00:00Z', 'čeká 0 min'],
  ])('%s → «%s»', (since, text) => {
    expect(waitingFor(since, now)).toBe(text);
  });

  it('keeps the numbers next to the threshold apart', () => {
    expect(exactPercent(89.99)).toBe('89,99');
    expect(exactPercent(90)).toBe('90,00');
  });
});
