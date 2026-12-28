import { AdminUser, AdminUsersPage, ApiErrorBody, Me } from '@solecheck/contracts';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { withSystemContext, type Tx } from '../server/db/request-context.ts';
import { queryString } from '../test/api.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf, get } from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing, createDraft, createUser } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { connect, eventually } from '../test/sockets.ts';
import { catchLogs } from '../test/wallet.ts';

/** plan.md M7.1: administrators search for people and change their roles. */
const prisma = testPrisma(6);
const system = <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);
let admin: Person;

beforeAll(async () => {
  admin = await signedIn(prisma, { role: 'admin' });
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

const errorOf = async (res: Response) => `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
const listUsers = (query: Record<string, string>, { token }: Person = admin) =>
  get(`/admin/users?${queryString(query)}`, token);
const found = async (query: Record<string, string>) =>
  AdminUsersPage.parse(await bodyOf(await listUsers(query), 'get', '/admin/users'));
const setRole = (userId: string, role: string, { token }: Person = admin) =>
  apiJson(`/admin/users/${userId}/role`, { role }, { token, method: 'PUT' });
const roleOf = async (id: string) =>
  (await system((tx) => tx.user.findUniqueOrThrow({ where: { id }, select: { role: true } }))).role;
const auditOf = (targetId: string) =>
  system((tx) =>
    tx.auditLog.findMany({ where: { targetId }, select: { action: true, actorId: true, data: true } }),
  );

/** A name and an address nobody else has. */
async function personNamed(name: string, email = `${crypto.randomUUID()}@example.test`) {
  const { id } = await createUser(prisma);
  await system((tx) => tx.user.update({ where: { id }, data: { name, email } }));
  return { id, email };
}

describe('GET /admin/users', () => {
  it('finds a part of an e-mail or of a name, whatever the case', async () => {
    const mark = crypto.randomUUID().slice(0, 8);
    const { id } = await personNamed(`Žofie ${mark} Dvořáková`, `zofie.${mark}@Example.test`);
    for (const q of [`E ${mark} dvoř`, `ofie.${mark.toUpperCase()}@exam`, ` ${mark} `]) {
      const { items } = await found({ q });
      expect(items.map((user) => user.id)).toEqual([id]);
      expect(items[0]).toMatchObject({ role: 'customer', deletedAt: null, phone: null });
      expect(items[0]).not.toHaveProperty('listingsCount');
    }
  });

  it('takes %, _ and a backslash as they are written', async () => {
    const mark = crypto.randomUUID().slice(0, 8);
    const { id } = await personNamed(`Sto %_\\ ${mark}`);
    await personNamed(`Sto abc ${mark}`);
    expect((await found({ q: `%_\\ ${mark}` })).items.map((user) => user.id)).toEqual([id]);
    expect((await found({ q: `o % ${mark}` })).items).toEqual([]);
    expect((await found({ q: `sto ___ ${mark}` })).items).toEqual([]);
  });

  it('goes through the pages from the newest, and a cursor is for its own search only', async () => {
    const mark = crypto.randomUUID().slice(0, 8);
    const ids: string[] = [];
    for (let i = 0; i < 5; i += 1) ids.unshift((await personNamed(`Strana ${mark}`)).id);
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const page: AdminUsersPage = await found({ q: mark, limit: '2', ...(cursor ? { cursor } : {}) });
      seen.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(seen).toEqual(ids);
    const { nextCursor } = await found({ q: mark, limit: '2' });
    const other = await listUsers({ q: 'jiné', limit: '2', cursor: nextCursor ?? '' });
    expect(await errorOf(other)).toBe('400 validation_failed');
  });

  it('never lists everybody: only the administrators may be asked for without a search', async () => {
    for (const query of [{}, { role: 'customer' }, { q: 'a' }, { q: '  a ' }, { q: 'a\0' }, { q: '\0\0' }]) {
      expect(await errorOf(await listUsers(query)), JSON.stringify(query)).toBe('400 validation_failed');
    }
    const { items } = await found({ role: 'admin', limit: '50' });
    expect(items.length).toBeGreaterThan(0);
    expect(new Set(items.map(({ role }) => role))).toEqual(new Set(['admin']));
  });

  it('writes neither the search nor anybody found into the log', async () => {
    const { email } = await personNamed('Tajný Zákazník');
    const lines = catchLogs();
    expect((await found({ q: email })).items).toHaveLength(1);
    expect(lines.some((line) => line.includes('/api/v1/admin/users'))).toBe(true);
    expect(lines.join('\n')).not.toMatch(new RegExp(`${email}|Tajný|Taj|q=`));
  });
});

describe('GET /admin/users/{id}', () => {
  it('shows the profile with the numbers of listings and purchases', async () => {
    const person = await signedIn(prisma);
    await createDraft(prisma, person.id);
    await createActiveListing(prisma, person.id);
    const res = await get(`/admin/users/${person.id}`, admin.token);
    expect(AdminUser.parse(await bodyOf(res, 'get', '/admin/users/{userId}'))).toMatchObject({
      id: person.id,
      hasPassword: true,
      providers: ['credential'],
      deletedAt: null,
      listingsCount: 2,
      ordersCount: 0,
    });
  });

  it('shows also an account that has been deleted', async () => {
    const { id } = await createUser(prisma);
    const gone = { email: `deleted+${id}@invalid`, name: 'Smazaný uživatel', deletedAt: new Date() };
    await system((tx) => tx.user.update({ where: { id }, data: gone }));
    const user = AdminUser.parse(await (await get(`/admin/users/${id}`, admin.token)).json());
    expect(user).toMatchObject({ email: gone.email, deletedAt: gone.deletedAt.toISOString() });
    expect(await errorOf(await setRole(id, 'admin'))).toBe('404 not_found');
  });

  it('answers 404 for nobody', async () => {
    expect(await errorOf(await get(`/admin/users/${crypto.randomUUID()}`, admin.token))).toBe(
      '404 not_found',
    );
    expect(await errorOf(await get('/admin/users/42', admin.token))).toBe('404 not_found');
    expect(await errorOf(await setRole(crypto.randomUUID(), 'admin'))).toBe('404 not_found');
  });
});

describe('PUT /admin/users/{id}/role', () => {
  it('counts from the next request, there and back, and every change is in the audit log', async () => {
    const person = await signedIn(prisma);
    expect((await listUsers({ role: 'admin' }, person)).status).toBe(403);
    const res = await setRole(person.id, 'admin');
    expect(AdminUser.parse(await bodyOf(res, 'put', '/admin/users/{userId}/role')).role).toBe('admin');
    // The same token as before.
    expect((await listUsers({ role: 'admin' }, person)).status).toBe(200);
    expect((await setRole(person.id, 'admin')).status).toBe(200);
    expect((await setRole(person.id, 'customer')).status).toBe(200);
    expect(await errorOf(await listUsers({ role: 'admin' }, person))).toBe('403 forbidden');
    expect(Me.parse(await (await get('/me', person.token)).json()).role).toBe('customer');
    expect(await auditOf(person.id)).toEqual([
      { action: 'user.role_change', actorId: admin.id, data: { from: 'customer', to: 'admin' } },
      { action: 'user.role_change', actorId: admin.id, data: { from: 'admin', to: 'customer' } },
    ]);
  });

  it('is not for oneself, and only for roles there are', async () => {
    expect(await errorOf(await setRole(admin.id, 'customer'))).toBe('409 own_role');
    expect(await errorOf(await setRole(admin.id.toUpperCase(), 'customer'))).toBe('409 own_role');
    expect(await roleOf(admin.id)).toBe('admin');
    const { id } = await createUser(prisma);
    expect(await errorOf(await setRole(id, 'owner'))).toBe('400 validation_failed');
  });

  it('takes the queues of the administration away from an open app', async () => {
    const person = await signedIn(prisma, { role: 'admin' });
    const device = await connect(person.token);
    expect((await setRole(person.id, 'customer')).status).toBe(200);
    await eventually(() => {
      expect(device.got('badges').map(({ adminQueues }) => adminQueues)).toEqual([null]);
    });
    expect((await setRole(person.id, 'admin')).status).toBe(200);
    await eventually(() => {
      expect(device.got('badges').at(-1)?.adminQueues?.products).toBeGreaterThan(0);
    });
  });

  it('leaves one of two administrators who demote each other at the same time', async () => {
    for (let round = 0; round < 8; round += 1) {
      const [a, b] = await Promise.all([
        signedIn(prisma, { role: 'admin' }),
        signedIn(prisma, { role: 'admin' }),
      ]);
      const answers = await Promise.all([setRole(b.id, 'customer', a), setRole(a.id, 'customer', b)]);
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 403]);
      expect([await roleOf(a.id), await roleOf(b.id)].sort()).toEqual(['admin', 'customer']);
    }
  });
});
