import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { AdminUser } from '@solecheck/contracts';
import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import { useNetworkState } from 'expo-network';
import { renderRouter } from 'expo-router/testing-library';
import { resetMock } from '../../../__mocks__/expo-secure-store';
import { saveToken } from '../../auth/token-store';
import { ADMIN } from '../../test/admin';
import { apiError, installFetch, ME, type FetchMock } from '../../test/api';
import { BADGES } from '../../test/orders';
import { pressAlert, spyOnAlert } from '../../test/selling';
import { FakeSocket } from '../../test/socket';
import { adminUser, QUEUES, userId, usersServer } from '../../test/users';

jest.mock('expo-network', () => ({ useNetworkState: jest.fn(() => ({})) }));

type Refreshing = { props: { onRefresh: () => void } };

/** AD5 and AD6 through the real routes. */
let fetchMock: FetchMock;
let alert: ReturnType<typeof spyOnAlert>;

beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(useNetworkState).mockReturnValue({});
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

const press = (testID: string) => fireEvent.press(screen.getByTestId(testID));
const shows = (testID: string) =>
  waitFor(() => {
    expect(screen.getByTestId(testID)).toBeOnTheScreen();
  });
const search = (text: string) => fireEvent.changeText(screen.getByTestId('user-search'), text);
const row = (n: number) => `user-${userId(n)}`;
const detail = `/admin/users/${userId(1)}`;

async function open(url: string, users: AdminUser[], first: string) {
  const api = usersServer(fetchMock, users);
  const app = await renderRouter('./app', { initialUrl: url });
  await shows(first);
  return { ...api, app };
}
const openUser = (overrides: Partial<AdminUser> = {}) => open(detail, [adminUser(1, overrides)], 'user');

describe('AD5', () => {
  it('leads from the administration over a search to a person', async () => {
    const { searches, app } = await open('/admin', [adminUser(1), adminUser(2)], 'admin-users');
    await press('admin-users');
    await shows('user-search');
    await search('p');
    await search(' petr1@ ');
    await shows(row(1));
    expect(screen.queryByTestId(row(2))).toBeNull();
    // Nothing for one letter, and never everybody.
    expect(searches).toEqual(['?q=petr1%40']);
    await press(row(1));
    await shows('user');
    expect(app.getPathname()).toBe(detail);
  });

  it('lists the administrators, and marks who is one and who has gone', async () => {
    const gone = adminUser(2, { deletedAt: ME.createdAt, email: `deleted+${userId(2)}@invalid` });
    const { searches } = await open('/admin/users', [adminUser(1, { role: 'admin' }), gone], 'only-admins');
    await press('only-admins');
    await shows(row(1));
    expect(screen.getByTestId(row(1))).toHaveTextContent(/Petr Svoboda.*petr1@example\.test.*Admin/);
    expect(searches).toEqual(['?role=admin']);
    await press('only-admins');
    await search('deleted');
    await shows(row(2));
    expect(screen.getByTestId(row(2))).toHaveTextContent(/Smazaný/);
  });

  it('says when there is nobody, and tries again after a failure', async () => {
    const { server } = await open('/admin/users', [], 'user-search');
    server.answer = () => apiError(500, 'internal_error');
    await search('nikdo');
    await waitFor(() => {
      expect(screen.getByText('Něco se pokazilo')).toBeOnTheScreen();
    });
    await fireEvent.press(screen.getByText('Zkusit znovu'));
    await shows('users-empty');
  });
});

describe('AD6', () => {
  it('shows the profile', async () => {
    await openUser();
    for (const text of [
      'petr1@example.test',
      '+420 777 123 456',
      'registrace 12. 3. 2026',
      'inzerátů 5 · objednávek 2',
    ]) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    expect(screen.getByLabelText('Zákazník')).toBeChecked();
  });

  it('gives and takes the role, each after a question', async () => {
    const { changes } = await openUser();
    await fireEvent.press(screen.getByLabelText('Administrátor'));
    expect(alert).toHaveBeenLastCalledWith(
      'Udělit roli administrátora?',
      'Petr Svoboda získá přístup k administraci.',
      expect.anything(),
    );
    expect(changes).toEqual([]);
    await act(async () => {
      pressAlert(alert, 'Udělit');
      pressAlert(alert, 'Udělit');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Administrátor')).toBeChecked();
    });
    expect(changes).toEqual([{ id: userId(1), body: { role: 'admin' } }]);
    await fireEvent.press(screen.getByLabelText('Zákazník'));
    await act(async () => {
      pressAlert(alert, 'Odebrat');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Zákazník')).toBeChecked();
    });
    expect(changes.at(-1)).toEqual({ id: userId(1), body: { role: 'customer' } });
  });

  it('does not let anybody change their own role', async () => {
    await open(`/admin/users/${ME.id}`, [adminUser(1, { id: ME.id, role: 'admin' })], 'user');
    expect(screen.getByText('Vlastní roli nemůžete změnit')).toBeOnTheScreen();
    expect(screen.getByLabelText('Zákazník')).toBeDisabled();
    await fireEvent.press(screen.getByLabelText('Zákazník'));
    expect(alert).not.toHaveBeenCalled();
  });

  it('has no role for a deleted account', async () => {
    await openUser({ deletedAt: ME.createdAt });
    expect(screen.getByTestId('user-deleted')).toBeOnTheScreen();
    expect(screen.queryByTestId('user-role')).toBeNull();
  });

  it('changes nothing offline', async () => {
    await openUser();
    jest.mocked(useNetworkState).mockReturnValue({ isConnected: false });
    const { onRefresh } = (screen.getByTestId('user').props as { refreshControl: Refreshing }).refreshControl
      .props;
    await act(() => {
      onRefresh();
    });
    await waitFor(() => {
      expect(screen.getByLabelText('Administrátor')).toBeDisabled();
    });
    expect(screen.getAllByText('Vyžaduje připojení').length).toBeGreaterThan(0);
  });

  it('cannot show an account offline, and says why', async () => {
    jest.mocked(useNetworkState).mockReturnValue({ isConnected: false });
    await open(detail, [adminUser(1)], 'admin-user');
    await waitFor(() => {
      expect(screen.getAllByText('Vyžaduje připojení').length).toBeGreaterThan(0);
    });
    expect(screen.queryByTestId('user')).toBeNull();
  });

  it('says that the account does not exist', async () => {
    await open(detail, [], 'user-gone');
    expect(screen.queryByTestId('user')).toBeNull();
  });
});

describe('losing the role', () => {
  it('shows when somebody else has been faster', async () => {
    const { server, app } = await openUser();
    server.me = { ...ADMIN, role: 'customer' };
    server.answer = () => apiError(403, 'forbidden');
    await fireEvent.press(screen.getByLabelText('Administrátor'));
    await act(async () => {
      pressAlert(alert, 'Udělit');
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(app.getPathname()).toBe('/account');
    });
  });

  it('closes the administration as soon as the queues are gone', async () => {
    const { server, app } = await openUser();
    const socket = await waitFor(() => FakeSocket.last());
    await act(() => {
      socket.receive({ type: 'badges', data: { ...BADGES, adminQueues: QUEUES } });
    });
    expect(app.getPathname()).toBe(detail);
    server.me = { ...ADMIN, role: 'customer' };
    await act(async () => {
      socket.receive({ type: 'badges', data: { ...BADGES, adminQueues: null } });
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(app.getPathname()).toBe('/account');
    });
  });
});
