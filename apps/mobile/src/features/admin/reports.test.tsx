import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AdminReportItem, MessageReport } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { ADMIN } from '../../test/admin';
import { apiError, installFetch, json, ME, type FetchMock } from '../../test/api';
import { conversation, message, mine, SELLER } from '../../test/chat';
import { pressAlert, spyOnAlert } from '../../test/selling';
import { FakeSocket } from '../../test/socket';

/** AD3 and AD4 through the real routes. */
let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;

const reportId = (n: number) => `0193f0a0-0000-7000-8000-0000000002b${n}`;

function report(n: number, overrides: Partial<MessageReport> = {}): AdminReportItem {
  return {
    report: {
      id: reportId(n),
      messageId: message(6).id,
      reason: 'scam',
      note: 'chce platbu mimo',
      status: 'open',
      createdAt: new Date(new Date().getFullYear(), 2, 12, 14, 20).toISOString(),
      resolvedAt: null,
      ...overrides,
    },
    message: message(6, { body: `nahlášená ${n}` }),
    context: [mine(5), message(7)],
    reporter: { id: ME.id, name: ME.name, memberSinceYear: 2026 },
    sender: SELLER,
    listingId: conversation().listing.id,
  };
}

beforeEach(async () => {
  jest.clearAllMocks();
  resetMock();
  FakeSocket.install();
  fetchMock = installFetch();
  alert = spyOnAlert();
  await saveToken('token-1');
});
afterEach(async () => {
  await act(() => Promise.resolve());
  fetchMock.mockReset();
});

/** The reports in memory, `pageSize` at a time, as the API gives them: by one status, or all. */
function reportsServer(reports: AdminReportItem[], pageSize = 20) {
  const server = { reports, refusal: null as Response | null };
  const decisions: { id: string; body: unknown }[] = [];
  fetchMock.mockImplementation((input, init) => {
    const { pathname, searchParams } = new URL(input as string);
    const path = pathname.replace('/api/v1', '');
    if (path === '/me') return Promise.resolve(json(200, ADMIN));
    if (path === '/admin/reports') {
      const status = searchParams.get('status');
      const start = Number(searchParams.get('cursor') ?? 0);
      const all = server.reports.filter((item) => status === null || item.report.status === status);
      const end = start + pageSize;
      const nextCursor = all.length > end ? String(end) : null;
      return Promise.resolve(json(200, { items: all.slice(start, end), nextCursor }));
    }
    const [, id, resolution] = /^\/admin\/reports\/([^/]+)(\/resolve)?$/.exec(path) ?? [];
    const item = server.reports.find((other) => other.report.id === id);
    if (id === undefined || !item) return Promise.resolve(apiError(404, 'not_found'));
    if (resolution === undefined) return Promise.resolve(json(200, item));
    const body = JSON.parse(init?.body as string) as { action: string };
    decisions.push({ id, body });
    if (server.refusal) return Promise.resolve(server.refusal);
    const status = body.action === 'resolve' ? 'resolved' : 'message_hidden';
    const closed = { ...item, report: { ...item.report, status } } as AdminReportItem;
    server.reports = server.reports.map((other) => (other === item ? closed : other));
    return Promise.resolve(json(200, closed.report));
  });
  return { server, decisions };
}

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const shows = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });
const row = (n: number) => `report-${reportId(n)}`;

async function openReport(reports = [report(1), report(2)]) {
  const api = reportsServer(reports);
  const app = await renderRouter('./app', { initialUrl: '/admin/reports' });
  await shows(row(1));
  await press(row(1));
  await shows('report');
  return { ...api, app };
}

describe('AD3', () => {
  it('leads from the administration to what waits', async () => {
    reportsServer([report(1), report(2, { status: 'resolved' })]);
    await renderRouter('./app', { initialUrl: '/admin' });
    await shows('admin-reports');
    await press('admin-reports');
    await shows(row(1));
    expect(screen.getByTestId(row(1))).toHaveTextContent(/nahlášená 1/);
    expect(within(screen.getByTestId(row(1))).getByText('Podvod')).toBeOnTheScreen();
    expect(screen.getByText('Petr Svoboda · nahlášeno 12. 3. 14:20')).toBeOnTheScreen();
    expect(screen.queryByTestId(row(2))).toBeNull();
  });

  it('finds the closed ones among all, also behind a page of open ones', async () => {
    const closed = [report(3, { status: 'resolved' }), report(4, { status: 'message_hidden' })];
    reportsServer([report(1), report(2), ...closed], 2);
    await renderRouter('./app', { initialUrl: '/admin/reports' });
    await shows(row(1));
    await fireEvent.press(screen.getByLabelText('Vyřízené'));
    await shows(row(3));
    expect(screen.getByTestId(row(3))).toHaveTextContent(/Vyřešeno/);
    expect(screen.getByTestId(row(4))).toHaveTextContent(/Zpráva skryta/);
    expect(screen.queryByTestId(row(1))).toBeNull();
  });

  it('says when nothing waits', async () => {
    reportsServer([]);
    await renderRouter('./app', { initialUrl: '/admin/reports' });
    await shows('reports-empty');
  });
});

describe('AD4', () => {
  it('shows the message between its neighbours, why and by whom it was reported', async () => {
    await openReport();
    expect(within(screen.getByTestId('reported-message')).getByText('nahlášená 1')).toBeOnTheScreen();
    expect(within(screen.getByTestId(`context-${mine(5).id}`)).getByText(/Jana Nováková/)).toBeOnTheScreen();
    expect(
      within(screen.getByTestId(`context-${message(7).id}`)).getByText(/Petr Svoboda/),
    ).toBeOnTheScreen();
    expect(screen.getByTestId('report-note')).toHaveTextContent('„chce platbu mimo“');
    // Nobody is blocked here (D2-13).
    expect(screen.queryByText(/stáhnout inzerát|zablokovat/i)).toBeNull();
  });

  it('closes a report and goes back to the queue', async () => {
    const { decisions, app } = await openReport();
    await press('resolve-report');
    await waitFor(() => {
      expect(app.getPathname()).toBe('/admin/reports');
    });
    expect(decisions).toEqual([{ id: reportId(1), body: { action: 'resolve' } }]);
    expect(screen.getByTestId('toast')).toHaveTextContent('Hlášení je vyřízené.');
    await waitFor(() => {
      expect(screen.queryByTestId(row(1))).toBeNull();
    });
    expect(screen.getByTestId(row(2))).toBeOnTheScreen();
  });

  it('hides a message only after a question', async () => {
    const { decisions } = await openReport();
    await press('hide-message');
    expect(alert).toHaveBeenCalledWith('Skrýt zprávu?', expect.any(String), expect.any(Array));
    expect(decisions).toEqual([]);
    await act(async () => {
      pressAlert(alert, 'Skrýt');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent('Zpráva je skrytá.');
    });
    expect(decisions).toEqual([{ id: reportId(1), body: { action: 'hide_message' } }]);
  });

  it('says when somebody else was faster', async () => {
    const { server, app } = await openReport();
    server.refusal = apiError(409, 'invalid_state');
    await press('resolve-report');
    await waitFor(() => {
      expect(screen.getByTestId('toast')).toHaveTextContent('Toto hlášení už vyřídil jiný administrátor.');
    });
    await waitFor(() => {
      expect(app.getPathname()).toBe('/admin/reports');
    });
  });

  it('offers nothing about a closed one', async () => {
    reportsServer([report(1, { status: 'message_hidden' })]);
    await renderRouter('./app', { initialUrl: `/admin/reports/${reportId(1)}` });
    await shows('report-closed');
    expect(screen.queryByTestId('hide-message')).toBeNull();
  });
});
