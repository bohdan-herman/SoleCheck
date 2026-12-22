import { ApiErrorBody, Me } from '@solecheck/contracts';
import { afterAll, describe, expect, it } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { apiJson, registerUser } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';

/** plan.md M1.6: GET/PATCH /me by the contract, no mass assignment, no access to anyone else. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

const patch = (body: unknown, token: string) => apiJson('/me', body, { token, method: 'PATCH' });

async function roleOf(userId: string) {
  return withSystemContext(prisma, (tx) =>
    tx.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true, email: true, name: true } }),
  );
}

describe('GET /me', () => {
  it('returns the caller by the contract', async () => {
    const { token, session } = await registerUser();
    const res = await apiJson('/me', undefined, { token });
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(validateAgainst(responseSchemaPointer('get', '/me', 200), body)).toEqual([]);
    expect(Me.parse(body)).toEqual(session.user);
  });

  it('answers 401 without a session and after logout', async () => {
    expect((await apiJson('/me')).status).toBe(401);
    const { token } = await registerUser();
    await apiJson('/auth/logout', {}, { token });
    expect((await apiJson('/me', undefined, { token })).status).toBe(401);
  });

  it('reads the role from the database on every request', async () => {
    const { token, session } = await registerUser();
    await withSystemContext(prisma, (tx) =>
      tx.user.update({ where: { id: session.user.id }, data: { role: 'admin' } }),
    );
    expect(Me.parse(await (await apiJson('/me', undefined, { token })).json()).role).toBe('admin');
  });

  it('answers 401 for a deleted (anonymised) account', async () => {
    const { token, session } = await registerUser();
    await withSystemContext(prisma, (tx) =>
      tx.user.update({ where: { id: session.user.id }, data: { deletedAt: new Date() } }),
    );
    expect((await apiJson('/me', undefined, { token })).status).toBe(401);
  });
});

describe('PATCH /me', () => {
  it('changes the name and the phone, and clears the phone', async () => {
    const { token } = await registerUser();
    const res = await patch({ name: 'Jana Nováková', phone: '+420777123456' }, token);
    expect(res.status).toBe(200);
    const body: unknown = await res.json();
    expect(validateAgainst(responseSchemaPointer('patch', '/me', 200), body)).toEqual([]);
    expect(Me.parse(body)).toMatchObject({ name: 'Jana Nováková', phone: '+420777123456' });
    expect(Me.parse(await (await patch({ phone: null }, token)).json()).phone).toBeNull();
  });

  it('refuses role, email and unknown fields with 400 and changes nothing (mass assignment)', async () => {
    const { token, session, email } = await registerUser();
    for (const body of [
      { role: 'admin' },
      { name: 'Jana', role: 'admin' },
      { email: 'jina@example.test' },
      { name: 'Jana', emailVerified: true },
      { id: crypto.randomUUID(), name: 'Jana' },
    ]) {
      const res = await patch(body, token);
      expect(res.status).toBe(400);
      expect(ApiErrorBody.parse(await res.json()).error.code).toBe('validation_failed');
    }
    expect(await roleOf(session.user.id)).toEqual({ role: 'customer', email, name: 'Jana Testovací' });
  });

  it('validates the phone (E.164) and the name', async () => {
    const { token } = await registerUser();
    for (const body of [{ phone: '777 123 456' }, { phone: '+0123' }, { name: 'J' }, {}]) {
      expect((await patch(body, token)).status).toBe(400);
    }
  });

  it("never touches another user's row", async () => {
    const alice = await registerUser();
    const bob = await registerUser();
    await patch({ name: 'Alice Nová' }, alice.token);
    expect((await roleOf(bob.session.user.id)).name).toBe('Jana Testovací');
    expect(Me.parse(await (await apiJson('/me', undefined, { token: bob.token })).json()).id).toBe(
      bob.session.user.id,
    );
  });

  it('answers 401 without a session', async () => {
    const res = await patch({ name: 'Jana' }, '');
    expect(res.status).toBe(401);
    expect(validateAgainst(responseSchemaPointer('patch', '/me', 401), await res.json())).toEqual([]);
  });
});
