import { RealtimeTicketInput, type RealtimeTicket } from '@solecheck/contracts';
import { Hono } from 'hono';
import { CLAIMS_HEADER } from '../durable/user-hub.ts';
import type { AppEnv } from '../env.ts';
import { authAgain, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import { API_BASE_PATH } from '../server/http/paths.ts';
import { parseJsonBody } from '../server/http/validate.ts';
import { invalidTicket, issueTicket, readTicket, readTicketSecret } from '../server/realtime/ticket.ts';
import { apiRateLimit, apiRefusal } from '../server/security/rate-limit.ts';

/** The WebSocket of a device (api.yaml tag `realtime`, protocol in architecture.md § 11.3). */
export const realtimeRoutes = new Hono<AppEnv>()
  .post('/ticket', requireAuth, apiRateLimit, requirePolicy('realtime.connect'), async (c) => {
    const { deviceId } = await parseJsonBody(c, RealtimeTicketInput);
    // Before the session is looked at: a sign-out that this look has missed comes after the ticket, and ends it.
    const issuedAt = Date.now();
    const { userId, sessionId, sessionExpiresAt } = await authAgain(c);
    const { ticket, expiresAt } = await issueTicket(
      readTicketSecret(c.env),
      { userId, sessionId, sessionExpiresAt: sessionExpiresAt.getTime(), deviceId },
      issuedAt,
    );
    const issued: RealtimeTicket = {
      ticket,
      // http → ws, https → wss.
      url: `${c.get('config').PUBLIC_API_URL.replace(/^http/, 'ws')}${API_BASE_PATH}/realtime`,
      expiresAt: expiresAt.toISOString(),
    };
    return c.json(issued);
  })
  // Counted per user of the ticket: many phones of one mobile network share an address. A forged
  // ticket costs a signature check and nothing else, like the token of a request.
  .get('/', async (c) => {
    if (c.req.header('upgrade')?.toLowerCase() !== 'websocket') {
      return c.body(null, 426, { Upgrade: 'websocket' });
    }
    const claims = await readTicket(readTicketSecret(c.env), c.req.query('ticket'));
    const refused = await apiRefusal(c, claims.userId);
    if (refused) return refused;
    const hub = c.env.USER_HUB.get(c.env.USER_HUB.idFromName(claims.userId));
    // A URL without the ticket: it has done its job, and nothing behind this point may log it.
    const { status, webSocket } = await hub.fetch('https://user-hub/', {
      headers: { Upgrade: 'websocket', [CLAIMS_HEADER]: JSON.stringify(claims) },
    });
    if (status !== 101 || !webSocket) throw invalidTicket();
    // A new response: the headers of the hub's own are immutable, and the middleware adds ours.
    return new Response(null, { status: 101, webSocket });
  });
