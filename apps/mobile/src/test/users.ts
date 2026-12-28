import type { AdminUser, Me } from '@solecheck/contracts';
import { ADMIN } from './admin';
import { apiError, json, ME, type FetchMock } from './api';
import { BADGES, march } from './orders';

export const userId = (n: number) => `0193f0a0-0000-7000-8030-${String(n).padStart(12, '0')}`;

export function adminUser(n: number, overrides: Partial<AdminUser> = {}): AdminUser {
  return {
    ...ME,
    id: userId(n),
    name: 'Petr Svoboda',
    email: `petr${n}@example.test`,
    phone: '+420777123456',
    createdAt: march(12),
    deletedAt: null,
    listingsCount: 5,
    ordersCount: 2,
    ...overrides,
  };
}

/** The accounts in memory, as the API gives them to an admin; `answer` replaces the next answer. */
export function usersServer(fetchMock: FetchMock, users: AdminUser[], me: unknown = ADMIN) {
  const server = { users, me, answer: null as (() => Response | Promise<Response>) | null };
  /** Of the list, as they were sent. */
  const searches: string[] = [];
  const changes: { id: string; body: unknown }[] = [];
  const respond = (input: unknown, init?: RequestInit): Response | Promise<Response> => {
    const { pathname, search, searchParams } = new URL(input as string);
    const path = pathname.replace('/api/v1', '');
    if (path === '/me') return json(200, server.me);
    if (path === '/me/badges') return json(200, { ...BADGES, adminQueues: QUEUES });
    if (path === '/realtime/ticket') {
      return json(200, { ticket: 'one-time ticket', url: 'wss://api.example.test/ws', expiresAt: march(12) });
    }
    if (!path.startsWith('/admin/users')) return apiError(404, 'not_found');
    if (path === '/admin/users') searches.push(search);
    const { answer } = server;
    server.answer = null;
    if (answer) return answer();
    if (path === '/admin/users') {
      const q = searchParams.get('q') ?? '';
      const role = searchParams.get('role');
      const items = server.users.filter(
        (user) => `${user.name} ${user.email}`.includes(q) && (role === null || user.role === role),
      );
      return json(200, { items, nextCursor: null });
    }
    const [, id, isRole] = /^\/admin\/users\/([^/]+)(\/role)?$/.exec(path) ?? [];
    const found = server.users.find((user) => user.id === id);
    if (!found) return apiError(404, 'not_found');
    if (isRole === undefined) return json(200, found);
    const body = JSON.parse(init?.body as string) as Pick<Me, 'role'>;
    changes.push({ id: found.id, body });
    const changed = { ...found, ...body };
    server.users = server.users.map((user) => (user === found ? changed : user));
    return json(200, changed);
  };
  fetchMock.mockImplementation((input, init) => Promise.resolve(respond(input, init)));
  return { server, searches, changes };
}

export const QUEUES = { aiReviews: 0, reports: 0, payouts: 0, products: 60 };
