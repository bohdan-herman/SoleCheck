import { ApiErrorBody, Badges, PING_FRAME, ServerEvent } from '@solecheck/contracts';
import {
  createExecutionContext,
  createMessageBatch,
  runDurableObjectAlarm,
  runInDurableObject,
} from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../index.ts';
import { MAX_SOCKET_AGE_MS, type UserHub } from '../durable/user-hub.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { createHub } from '../server/realtime/hub.ts';
import { issueTicket, readTicketSecret } from '../server/realtime/ticket.ts';
import { announceMessage } from '../server/chat/fanout.ts';
import { BASE_URL, callApi } from '../test/api.ts';
import { apiJson, registerUser, STRONG_PASSWORD } from '../test/auth.ts';
import { bodyOf, get, send, startChat } from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { addAllPhotos, createDraft, createInReview } from '../test/fixtures.ts';
import { testJpeg } from '../test/jpeg.ts';
import { signedIn } from '../test/sellers.ts';
import { connect, eventually, ticketFor, upgrade } from '../test/sockets.ts';

/** plan.md M4.3: who may connect, who is told what, and when a socket has to go. */
const prisma = testPrisma(4);
afterAll(() => prisma.$disconnect());
afterEach(() => {
  vi.restoreAllMocks();
});

const system = <T>(fn: Parameters<typeof withSystemContext<T>>[1]) => withSystemContext(prisma, fn);
const hubOf = (userId: string) => env.USER_HUB.get(env.USER_HUB.idFromName(userId));
const inHub = <T>(userId: string, fn: (hub: UserHub, ctx: DurableObjectState) => T | Promise<T>) =>
  runInDurableObject(hubOf(userId), fn);

async function errorOf(res: Response) {
  return `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
}

const REVOKED = { code: 4401, reason: 'session_revoked' };

describe('POST /realtime/ticket', () => {
  it('needs a session and the id of the device', async () => {
    const { token } = await registerUser();
    const deviceId = crypto.randomUUID();
    expect(await errorOf(await apiJson('/realtime/ticket', { deviceId }))).toBe('401 unauthenticated');
    expect(await errorOf(await apiJson('/realtime/ticket', { deviceId: 'phone' }, { token }))).toBe(
      '400 validation_failed',
    );
    const res = await apiJson('/realtime/ticket', { deviceId }, { token });
    const { ticket, url } = await res.json<{ ticket: string; url: string }>();
    expect(url).toBe('ws://localhost:8787/api/v1/realtime');
    // Nothing that would open the API itself.
    expect(Buffer.from(ticket.split('.')[0] ?? '', 'base64url').toString()).not.toContain(token.slice(0, 12));
  });
});

describe('GET /realtime', () => {
  it('opens a socket and answers pings', async () => {
    const { token } = await registerUser();
    const device = await connect(token);
    expect(device.got('hello')[0]?.heartbeatSec).toBe(30);
    device.socket.send(PING_FRAME);
    await eventually(() => {
      expect(device.got('pong')).toHaveLength(1);
    });
    // The same in other words, and what is not in the protocol at all.
    device.socket.send('{ "type": "ping", "data": {} }');
    device.socket.send('{"type":"message.created","data":{}}');
    device.socket.send('nonsense');
    await eventually(() => {
      expect(device.got('pong')).toHaveLength(2);
      expect(device.got('error')).toHaveLength(2);
    });
    device.socket.send('x'.repeat(2000));
    await eventually(() => {
      expect(device.close?.code).toBe(1009);
    });
  });

  it('refuses a used, a forged and a missing ticket, and a plain request', async () => {
    const { token } = await registerUser();
    const ticket = await ticketFor(token);
    expect((await upgrade(ticket)).status).toBe(101);
    expect(await errorOf(await upgrade(ticket))).toBe('401 invalid_ticket');
    expect(await errorOf(await upgrade(`${await ticketFor(token)}x`))).toBe('401 invalid_ticket');
    expect(await errorOf(await upgrade(''))).toBe('401 invalid_ticket');
    expect((await upgrade(await ticketFor(token), {})).status).toBe(426);
  });

  it('lets exactly one of several racing requests use a ticket', async () => {
    const { token } = await registerUser();
    const ticket = await ticketFor(token);
    const answers = await Promise.all([1, 2, 3, 4, 5].map(() => upgrade(ticket)));
    expect(answers.map(({ status }) => status).sort()).toEqual([101, 401, 401, 401, 401]);
  });

  it('remembers used tickets in storage, only as long as it has to, and stores nothing else', async () => {
    const chat = await startChat(prisma);
    const device = await connect(chat.seller.token);
    await send(chat.id, chat.buyer.token, { body: 'Tajný text zprávy' });
    await eventually(() => {
      expect(device.got('message.created')).toHaveLength(1);
    });
    const stored = await inHub(chat.seller.id, (_, ctx) => [...ctx.storage.kv.list()]);
    expect(stored).toHaveLength(1);
    expect(stored[0]?.[0]).toMatch(/^nonce:/);
    expect(JSON.stringify(stored)).not.toContain('Tajný');

    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60_000);
    expect(await runDurableObjectAlarm(hubOf(chat.seller.id))).toBe(true);
    expect(await inHub(chat.seller.id, (_, ctx) => [...ctx.storage.kv.list()])).toEqual([]);
  });

  it('forgets sign-outs too, also when nobody ever connects again', async () => {
    const { token, email, session } = await registerUser();
    const { id: userId } = session.user;
    const stored = () => inHub(userId, (_, ctx) => [...ctx.storage.kv.list()].map(([key]) => key));
    const forget = async () => {
      const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10 * 60_000);
      const ran = await runDurableObjectAlarm(hubOf(userId));
      now.mockRestore();
      return ran;
    };
    const res = await apiJson(
      '/auth/password/change',
      { currentPassword: STRONG_PASSWORD, newPassword: 'Zelene-Tkanicky-V-Metru-9' },
      { token },
    );
    expect(res.status).toBe(204);
    expect(await stored()).toEqual(['revoked-all']);
    expect(await forget()).toBe(true);
    expect(await stored()).toEqual([]);
    // The alarm has gone off; the next sign-out sets it again.
    const login = await apiJson('/auth/login', { email, password: 'Zelene-Tkanicky-V-Metru-9' });
    const { token: second } = await login.json<{ token: string }>();
    expect((await apiJson('/auth/logout', {}, { token: second })).status).toBe(204);
    expect(await stored()).toEqual([expect.stringMatching(/^revoked:/)]);
    expect(await forget()).toBe(true);
    expect(await stored()).toEqual([]);
  });

  it('never logs a ticket, a token or a text', async () => {
    const lines: string[] = [];
    for (const method of ['log', 'warn', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((...args) => void lines.push(args.join(' ')));
    }
    const chat = await startChat(prisma);
    const ticket = await ticketFor(chat.buyer.token);
    await upgrade(ticket);
    await upgrade(ticket);
    await send(chat.id, chat.buyer.token, { body: 'Tajný text zprávy' });
    const all = lines.join('\n');
    expect(all).toContain('"route":"/api/v1/realtime"');
    for (const secret of [ticket, ticket.split('.')[1] ?? '', chat.buyer.token, 'Tajný', 'ticket=']) {
      expect(all).not.toContain(secret);
    }
  });
});

describe('delivery', () => {
  it('tells every device of both people about a message, and nobody else', async () => {
    const chat = await startChat(prisma);
    const stranger = await signedIn(prisma);
    const [buyer, sellerPhone, sellerTablet, other] = await Promise.all([
      connect(chat.buyer.token),
      connect(chat.seller.token),
      connect(chat.seller.token),
      connect(stranger.token),
    ]);
    const message = await send(chat.id, chat.buyer.token, { body: 'Ahoj' });
    await eventually(() => {
      for (const device of [buyer, sellerPhone, sellerTablet]) {
        expect(device.got('message.created')).toEqual([message]);
      }
      expect(sellerPhone.got('badges').at(-1)?.unreadConversations).toBe(1);
    });

    const res = await apiJson(
      `/conversations/${chat.id}/read`,
      { lastMessageId: message.id },
      { token: chat.seller.token },
    );
    expect(res.status).toBe(204);
    await eventually(() => {
      for (const device of [buyer, sellerPhone, sellerTablet]) {
        expect(device.got('message.read')).toMatchObject([
          { conversationId: chat.id, readerId: chat.seller.id, lastMessageId: message.id },
        ]);
      }
      expect(sellerTablet.got('badges').at(-1)?.unreadConversations).toBe(0);
    });
    expect(other.events.map(({ type }) => type)).toEqual(['hello']);
  });

  it('sends a repeated request nowhere', async () => {
    const chat = await startChat(prisma);
    const seller = await connect(chat.seller.token);
    const input = { clientMessageId: crypto.randomUUID(), body: 'Jednou' };
    await send(chat.id, chat.buyer.token, input);
    await send(chat.id, chat.buyer.token, input, 200);
    await send(chat.id, chat.buyer.token, { body: 'Podruhé' });
    await eventually(() => {
      expect(seller.got('message.created').at(-1)?.body).toBe('Podruhé');
    });
    expect(seller.got('message.created')).toHaveLength(2);
  });

  it('never fails the request it follows', async () => {
    const chat = await startChat(prisma);
    const broken = vi.spyOn(env.USER_HUB, 'get').mockImplementation(() => {
      throw new Error('the hub is away');
    });
    const errors = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const message = await send(chat.id, chat.buyer.token, { body: 'Dorazí i tak' });
    const hub = createHub(env.USER_HUB);
    await expect(
      announceMessage({ prisma, hub, queue: env.NOTIFY_QUEUE }, message, chat.seller.id),
    ).resolves.toBeUndefined();
    expect(errors.mock.calls.join()).toContain('realtime_deliver_failed');
    expect(errors.mock.calls.join()).not.toContain('Dorazí');
    broken.mockRestore();
  });

  it('counts only sockets that are alive', async () => {
    const { token, session } = await registerUser();
    const deviceId = crypto.randomUUID();
    const first = await connect(token, deviceId);
    const again = await connect(token, deviceId);
    await eventually(() => {
      expect(first.close).toEqual({ code: 1000, reason: 'replaced' });
    });
    const event: ServerEvent = { type: 'pong', data: {} };
    const hub = hubOf(session.user.id);
    expect(await hub.deliver([event])).toBe(1);
    await connect(token);
    expect(await hub.deliver([event])).toBe(2);
    again.socket.close(1000, 'bye');
    await eventually(async () => {
      expect(await hub.deliver([event])).toBe(1);
    });
    // A phone without signal closes nothing, it only stops pinging.
    const later = Date.now() + 91_000;
    expect(
      await inHub(session.user.id, (instance) => {
        const now = vi.spyOn(Date, 'now').mockReturnValue(later);
        const reached = instance.deliver([event]);
        now.mockRestore();
        return reached;
      }),
    ).toBe(0);
  });

  it('shows a withdrawn pair in the chat, to the buyer without saying why', async () => {
    const chat = await startChat(prisma);
    await send(chat.id, chat.buyer.token, { body: 'Ahoj' });
    const [buyer, seller] = await Promise.all([connect(chat.buyer.token), connect(chat.seller.token)]);
    const act = (action: string) =>
      apiJson(`/listings/${chat.listingId}/${action}`, undefined, {
        method: 'POST',
        token: chat.seller.token,
      });
    expect((await act('withdraw')).status).toBe(200);
    await eventually(() => {
      const withdrawn = [{ conversationId: chat.id, listingStatus: 'withdrawn' }];
      expect(buyer.got('conversation.updated')).toEqual(withdrawn);
      expect(seller.got('conversation.updated')).toEqual(withdrawn);
      expect(seller.got('badges').at(-1)?.activeListings).toBe(0);
    });
    expect((await act('reopen')).status).toBe(200);
    await eventually(() => {
      expect(seller.got('conversation.updated').at(-1)?.listingStatus).toBe('draft');
      expect(buyer.got('conversation.updated')).toHaveLength(2);
    });
    expect(buyer.got('conversation.updated').at(-1)?.listingStatus).toBe('withdrawn');
  });
});

describe('AI checks', () => {
  it('tell the waiting seller about every step, and buyers in the chat when the pair is on sale', async () => {
    const chat = await startChat(prisma);
    await send(chat.id, chat.buyer.token, { body: 'Ahoj' });
    const [buyer, seller] = await Promise.all([connect(chat.buyer.token), connect(chat.seller.token)]);
    const { listing, check } = await createInReview(prisma, chat.seller.id);
    const admin = await signedIn(prisma, { role: 'admin' });
    const key = crypto.randomUUID();
    const decide = () =>
      callApi(`/api/v1/admin/ai-reviews/${check.id}/decision`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${admin.token}`,
          'content-type': 'application/json',
          'idempotency-key': key,
        },
        body: JSON.stringify({ decision: 'approve' }),
      });
    expect((await decide()).status).toBe(200);
    const reviewed = [{ listingId: listing.id, aiCheckId: check.id, status: 'reviewed' }];
    await eventually(() => {
      expect(seller.got('ai_check.updated')).toEqual(reviewed);
      expect(seller.got('badges').at(-1)).toMatchObject({ activeListings: 2, pendingAiChecks: 0 });
    });
    // The same decision once more is an answer, not an event.
    expect((await decide()).status).toBe(200);
    await send(chat.id, chat.buyer.token, { body: 'Poté' });
    await eventually(() => {
      expect(seller.got('message.created')).toHaveLength(1);
    });
    expect(seller.got('ai_check.updated')).toEqual(reviewed);
    // Somebody else's check is nobody else's business.
    expect(buyer.got('ai_check.updated')).toEqual([]);
  });

  it('go from queued to published on the seller’s screen', async () => {
    const seller = await signedIn(prisma);
    const { id: listingId } = await createDraft(prisma, seller.id);
    await addAllPhotos(prisma, listingId);
    const photos = await system((tx) => tx.listingPhoto.findMany({ where: { listingId } }));
    await Promise.all(photos.map(({ url }) => env.MEDIA.put(url, testJpeg())));
    const phone = await connect(seller.token);
    const res = await apiJson(`/listings/${listingId}/submit`, undefined, {
      method: 'POST',
      token: seller.token,
    });
    const { id: aiCheckId } = await res.json<{ id: string }>();
    await worker.queue(
      createMessageBatch('ai-checks', [
        { id: '1', timestamp: new Date(), attempts: 1, body: { aiCheckId, listingId } },
      ]),
      env,
    );
    await eventually(() => {
      expect(phone.got('ai_check.updated').map(({ status }) => status)).toEqual([
        'queued',
        'running',
        'completed',
      ]);
      expect(phone.got('badges').at(-1)).toMatchObject({ activeListings: 1, pendingAiChecks: 0 });
    });
  });
});

describe('a session that ends', () => {
  it('takes its own socket with it on sign-out, and leaves the other devices', async () => {
    const { token, email, session } = await registerUser();
    const second = await apiJson('/auth/login', { email, password: STRONG_PASSWORD });
    const { token: otherToken } = await second.json<{ token: string }>();
    const [phone, tablet] = await Promise.all([connect(token), connect(otherToken)]);
    const spare = await ticketFor(token);
    expect((await apiJson('/auth/logout', {}, { token })).status).toBe(204);
    await eventually(() => {
      expect(phone.close).toEqual(REVOKED);
    });
    expect(tablet.close).toBeNull();
    // A ticket taken just before the sign-out is worthless, and there will be no other.
    expect(await errorOf(await upgrade(spare))).toBe('401 invalid_ticket');
    expect((await apiJson('/realtime/ticket', { deviceId: crypto.randomUUID() }, { token })).status).toBe(
      401,
    );
    expect(await hubOf(session.user.id).deliver([])).toBe(1);
  });

  it('takes every socket with it when the password changes; this device comes back', async () => {
    const { token, email } = await registerUser();
    const second = await apiJson('/auth/login', { email, password: STRONG_PASSWORD });
    const { token: otherToken } = await second.json<{ token: string }>();
    const devices = await Promise.all([connect(token), connect(otherToken)]);
    const spare = await ticketFor(otherToken);
    const res = await apiJson(
      '/auth/password/change',
      { currentPassword: STRONG_PASSWORD, newPassword: 'Zelene-Tkanicky-V-Metru-9' },
      { token },
    );
    expect(res.status).toBe(204);
    await eventually(() => {
      for (const { close } of devices) expect(close).toEqual(REVOKED);
    });
    expect(await errorOf(await upgrade(spare))).toBe('401 invalid_ticket');
    await connect(token);
    const refused = await apiJson(
      '/realtime/ticket',
      { deviceId: crypto.randomUUID() },
      { token: otherToken },
    );
    expect(refused.status).toBe(401);
  });
});

describe('a ticket asked for while the session ends (review-m8.md SEC-002)', () => {
  /** Its headers are here and the session is good; the body comes only after `meanwhile`. */
  async function slowTicket(token: string, meanwhile: () => Promise<void>): Promise<Response> {
    const body = JSON.stringify({ deviceId: crypto.randomUUID() });
    let isAsked = false;
    const stream = new ReadableStream<Uint8Array>(
      {
        async pull(controller) {
          if (isAsked) return;
          isAsked = true;
          await meanwhile();
          controller.enqueue(new TextEncoder().encode(body));
          controller.close();
        },
      },
      { highWaterMark: 0 },
    );
    return worker.fetch(
      new Request(`${BASE_URL}/api/v1/realtime/ticket`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          'content-length': String(body.length),
        },
        body: stream,
      }),
      env,
      createExecutionContext(),
    );
  }

  it('is not issued any more', async () => {
    const { token, email } = await registerUser();
    const thief = await apiJson('/auth/login', { email, password: STRONG_PASSWORD });
    const { token: stolen } = await thief.json<{ token: string }>();
    const res = await slowTicket(stolen, async () => {
      const changed = await apiJson(
        '/auth/password/change',
        { currentPassword: STRONG_PASSWORD, newPassword: 'Zelene-Tkanicky-V-Metru-9' },
        { token },
      );
      expect(changed.status).toBe(204);
    });
    expect(await errorOf(res)).toBe('401 unauthenticated');
  });

  it('is issued to a session that goes on, however slow the body', async () => {
    const { token } = await registerUser();
    const res = await slowTicket(token, () => scheduler.wait(20));
    const { ticket } = await res.json<{ ticket: string }>();
    expect((await upgrade(ticket)).status).toBe(101);
  });
});

describe('the end of a socket (review-m8.md SEC-010)', () => {
  const EVENT: ServerEvent = { type: 'pong', data: {} };
  const WANTS_TICKET = { code: 4401, reason: 'ticket_needed' };

  /** What the hub does at another time, with a phone that has just pinged. */
  function deliverAt(userId: string, at: number): Promise<number> {
    return inHub(userId, (hub, ctx) => {
      const now = vi.spyOn(Date, 'now').mockReturnValue(at);
      vi.spyOn(ctx, 'getWebSocketAutoResponseTimestamp').mockReturnValue(new Date(at));
      const reached = hub.deliver([EVENT]);
      now.mockRestore();
      return reached;
    });
  }

  it('comes with the end of the session, before anything more is sent', async () => {
    const { token, session } = await registerUser();
    const { id: userId } = session.user;
    const claims = { userId, sessionId: crypto.randomUUID(), deviceId: crypto.randomUUID() };
    const endingAt = async (sessionExpiresAt: number) =>
      (await issueTicket(readTicketSecret(env), { ...claims, sessionExpiresAt })).ticket;
    expect(await errorOf(await upgrade(await endingAt(Date.now())))).toBe('401 invalid_ticket');

    const sessionExpiresAt = Date.now() + 60 * 60_000;
    const { webSocket } = await upgrade(await endingAt(sessionExpiresAt));
    const closed = new Promise((resolve) => {
      webSocket?.addEventListener('close', ({ code, reason }) => {
        resolve({ code, reason });
      });
    });
    const frames: unknown[] = [];
    webSocket?.addEventListener('message', ({ data }) => frames.push(JSON.parse(String(data))));
    webSocket?.accept();
    expect(await deliverAt(userId, sessionExpiresAt - 1)).toBe(1);
    expect(await deliverAt(userId, sessionExpiresAt)).toBe(0);
    expect(await closed).toEqual(WANTS_TICKET);
    expect(frames.map((frame) => ServerEvent.parse(frame).type)).toEqual(['hello', 'pong']);
    // Its session has not ended for the API, so the app is back at once.
    await connect(token);
  });

  it('comes after a day at the latest', async () => {
    const { token, session } = await registerUser();
    const { id: userId } = session.user;
    const opened = Date.now();
    const device = await connect(token);
    expect(await deliverAt(userId, opened + MAX_SOCKET_AGE_MS - 1)).toBe(1);
    expect(await deliverAt(userId, Date.now() + MAX_SOCKET_AGE_MS)).toBe(0);
    await eventually(() => {
      expect(device.close).toEqual(WANTS_TICKET);
    });
    expect(device.got('pong')).toHaveLength(1);
    await connect(token);
    expect(await hubOf(userId).deliver([EVENT])).toBe(1);
  });
});

describe('GET /me/badges', () => {
  it('counts conversations with something new, and what belongs to the caller', async () => {
    const chat = await startChat(prisma);
    await send(chat.id, chat.buyer.token, { body: '1' });
    await send(chat.id, chat.buyer.token, { body: '2' });
    await createInReview(prisma, chat.seller.id);
    const badges = async (token: string) =>
      Badges.parse(await bodyOf(await get('/me/badges', token), 'get', '/me/badges'));
    expect(await badges(chat.seller.token)).toEqual({
      unreadConversations: 1,
      salesToShip: 0,
      ordersInTransit: 0,
      activeListings: 1,
      pendingAiChecks: 1,
      adminQueues: null,
    });
    expect((await badges(chat.buyer.token)).unreadConversations).toBe(0);
    expect((await get('/me/badges')).status).toBe(401);
  });

  it('gives administrators their queues, and still only their own numbers', async () => {
    const chat = await startChat(prisma);
    const { id } = await send(chat.id, chat.buyer.token, { body: 'x' });
    await system((tx) => tx.message.update({ where: { id }, data: { reported: true } }));
    const admin = await signedIn(prisma, { role: 'admin' });
    const badges = Badges.parse(await (await get('/me/badges', admin.token)).json());
    expect(badges).toMatchObject({ unreadConversations: 0, activeListings: 0, pendingAiChecks: 0 });
    expect(badges.adminQueues?.products).toBeGreaterThan(0);
  });
});
