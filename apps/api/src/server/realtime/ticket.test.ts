import { describe, expect, it } from 'vitest';
import { issueTicket, readTicket, readTicketSecret, TICKET_TTL_MS } from './ticket.ts';

const SECRET = 'unit-test-secret-of-at-least-32-characters';
const NOW = 1_800_000_000_000;
const WHO = {
  userId: crypto.randomUUID(),
  deviceId: crypto.randomUUID(),
  sessionId: crypto.randomUUID(),
  sessionExpiresAt: NOW + 30 * 24 * 60 * 60_000,
};

describe('WebSocket tickets', () => {
  it('say who, on which device and in which session, for a minute', async () => {
    const { ticket, expiresAt } = await issueTicket(SECRET, WHO, NOW);
    expect(expiresAt.getTime()).toBe(NOW + 60_000);
    expect(await readTicket(SECRET, ticket, NOW + TICKET_TTL_MS - 1)).toMatchObject(WHO);
    await expect(readTicket(SECRET, ticket, NOW + TICKET_TTL_MS)).rejects.toMatchObject({
      status: 401,
      code: 'invalid_ticket',
    });
  });

  it('are never the same twice', async () => {
    const [a, b] = await Promise.all([issueTicket(SECRET, WHO, NOW), issueTicket(SECRET, WHO, NOW)]);
    expect(a.ticket).not.toBe(b.ticket);
  });

  it('cannot be changed, signed with another secret or made up', async () => {
    const { ticket } = await issueTicket(SECRET, WHO, NOW);
    const [payload = '', signature = ''] = ticket.split('.');
    const claims: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString());
    const forged = Buffer.from(
      JSON.stringify({ ...(claims as object), userId: crypto.randomUUID() }),
    ).toString('base64url');
    const { ticket: foreign } = await issueTicket(`${SECRET}-other`, WHO, NOW);
    for (const bad of [
      `${forged}.${signature}`,
      `${payload}.`,
      payload,
      `${ticket}.x`,
      foreign,
      '',
      'a.b',
      undefined,
    ]) {
      await expect(readTicket(SECRET, bad, NOW)).rejects.toMatchObject({ code: 'invalid_ticket' });
    }
  });

  it('need a real secret, whose value no error repeats', () => {
    expect(() => readTicketSecret({})).toThrow('REALTIME_TICKET_SECRET');
    expect(() => readTicketSecret({ REALTIME_TICKET_SECRET: 'short-one' })).toThrow(/^(?!.*short-one)/);
  });
});
