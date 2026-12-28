import type { ServerEvent } from '@solecheck/contracts';
import { createExecutionContext, createMessageBatch, getQueueResult } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import worker from '../index.ts';
import { announceMessage } from '../server/chat/fanout.ts';
import { withRequestContext, withSystemContext } from '../server/db/request-context.ts';
import { announceCheck } from '../server/listings/announce.ts';
import type { Delivery } from '../server/notify/delivery.ts';
import {
  PushUnavailableError,
  type PushMessage,
  type PushSender,
  type PushStatus,
} from '../server/notify/expo-push.ts';
import type { NotificationJob } from '../server/notify/job.ts';
import { checkPushReceipts, RECEIPTS_PREFIX } from '../server/notify/receipts.ts';
import { apiJson, STRONG_PASSWORD } from '../test/auth.ts';
import { imageKeyOf, send, startChat } from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { createInReview } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { deliverNotifications } from './notifications.ts';

/** plan.md M4.4: who gets a push, what it says, and what becomes of phones without the app. */
const prisma = testPrisma(4);
afterAll(() => prisma.$disconnect());
afterEach(async () => {
  vi.restoreAllMocks();
  const { keys } = await env.CACHE.list({ prefix: RECEIPTS_PREFIX });
  await Promise.all(keys.map(({ name }) => env.CACHE.delete(name)));
});

const system = <T>(fn: Parameters<typeof withSystemContext<T>>[1]) => withSystemContext(prisma, fn);
const newToken = () => `ExponentPushToken[${crypto.randomUUID()}]`;

async function register(person: Person, token = newToken()): Promise<string> {
  const res = await apiJson('/me/push-tokens', { token, platform: 'android' }, { token: person.token });
  expect(res.status).toBe(204);
  return token;
}
const rowOf = (token: string) => system((tx) => tx.pushToken.findUnique({ where: { token } }));

/** Expo with prepared answers, remembering what it was asked. */
function fakeExpo(answer: (message: PushMessage) => PushStatus = () => ({ status: 'ok' })) {
  const requests: PushMessage[][] = [];
  const receipts = new Map<string, PushStatus>();
  const sender: PushSender = {
    send(messages) {
      requests.push([...messages]);
      return Promise.resolve(messages.map(answer));
    },
    receipts: (ids) => Promise.resolve(new Map([...receipts].filter(([id]) => ids.includes(id)))),
  };
  return { sender, requests, receipts };
}

async function deliver(sender: PushSender, jobs: unknown[]) {
  const batch = createMessageBatch(
    'notifications',
    jobs.map((body, i) => ({ id: String(i), timestamp: new Date(), attempts: 1, body })),
  );
  const ctx = createExecutionContext();
  await deliverNotifications({ prisma, cache: env.CACHE, sender }, batch);
  return getQueueResult(batch, ctx);
}

/** What a change would tell people, with a given number of open devices. */
function delivery(sockets: number) {
  const queued: NotificationJob[] = [];
  const events: [string, ServerEvent][] = [];
  const fake: Delivery = {
    prisma,
    hub: {
      deliver(userId, sent) {
        events.push(...sent.map((event): [string, ServerEvent] => [userId, event]));
        return Promise.resolve(sockets);
      },
      disconnectSession: () => Promise.resolve(),
      disconnectAll: () => Promise.resolve(),
    },
    queue: {
      send(job) {
        queued.push(job as NotificationJob);
        return Promise.resolve({} as QueueSendResponse);
      },
    },
  };
  return { fake, queued, events };
}

describe('POST /me/push-tokens', () => {
  it('belongs to whoever is signed in on the phone now', async () => {
    const [first, second] = [await signedIn(prisma), await signedIn(prisma)];
    const token = await register(first);
    const before = await rowOf(token);
    await register(first, token);
    expect((await rowOf(token))?.lastSeenAt.getTime()).toBeGreaterThan(before?.lastSeenAt.getTime() ?? 0);
    await register(second, token);
    expect(await rowOf(token)).toMatchObject({ id: before?.id, userId: second.id, platform: 'android' });
    // The first one's sign-out no longer touches it.
    await apiJson('/auth/logout', { pushToken: token }, { token: first.token });
    expect(await rowOf(token)).not.toBeNull();
    await apiJson('/auth/logout', { pushToken: token }, { token: second.token });
    expect(await rowOf(token)).toBeNull();
  });

  it('works again after having been switched off', async () => {
    const person = await signedIn(prisma);
    const token = await register(person);
    await system((tx) => tx.pushToken.update({ where: { token }, data: { disabledAt: new Date() } }));
    await register(person, token);
    expect((await rowOf(token))?.disabledAt).toBeNull();
  });

  it('refuses guests and what is not a token, and shows nobody anybody’s', async () => {
    const [person, other] = [await signedIn(prisma), await signedIn(prisma)];
    const input = { token: newToken(), platform: 'android' };
    expect((await apiJson('/me/push-tokens', input)).status).toBe(401);
    for (const bad of [
      { ...input, token: 'https://example.test' },
      { ...input, platform: 'web' },
      { ...input, userId: other.id },
    ]) {
      expect((await apiJson('/me/push-tokens', bad, { token: person.token })).status).toBe(400);
    }
    const token = await register(person);
    const seen = await withRequestContext(prisma, { kind: 'user', userId: other.id, role: 'admin' }, (tx) =>
      tx.pushToken.findMany({ where: { token } }),
    );
    expect(seen).toEqual([]);
  });

  it('is forgotten with a changed password, on every device', async () => {
    const person = await signedIn(prisma);
    const token = await register(person);
    await apiJson(
      '/auth/password/change',
      { currentPassword: STRONG_PASSWORD, newPassword: 'Zelene-Tkanicky-V-Metru-9' },
      { token: person.token },
    );
    expect(await rowOf(token)).toBeNull();
  });
});

describe('when a push goes out', () => {
  it('only to somebody without an open socket, never to the sender', async () => {
    const chat = await startChat(prisma);
    const message = await send(chat.id, chat.buyer.token, { body: 'Tajný text' });
    const [offline, online] = [delivery(0), delivery(1)];
    await announceMessage(offline.fake, message, chat.seller.id);
    await announceMessage(online.fake, message, chat.seller.id);
    expect(offline.queued).toEqual([{ kind: 'message', messageId: message.id, recipientId: chat.seller.id }]);
    expect(online.queued).toEqual([]);
  });

  it('for the result of an AI check, not for its steps', async () => {
    const seller = await signedIn(prisma);
    const { check } = await createInReview(prisma, seller.id);
    const offline = delivery(0);
    await announceCheck(offline.fake, check.id);
    expect(offline.queued).toEqual([{ kind: 'ai_check', aiCheckId: check.id, status: 'needs_review' }]);
    const running = await createInReview(prisma, seller.id, {
      status: 'running',
      reviewReason: null,
      completedAt: null,
    });
    await announceCheck(offline.fake, running.check.id);
    expect(offline.queued).toHaveLength(1);
    expect(offline.events.at(-1)?.[1]).toMatchObject({
      type: 'ai_check.updated',
      data: { status: 'running' },
    });
  });

  it('and a queue out of order is no error for anybody', async () => {
    const chat = await startChat(prisma);
    const message = await send(chat.id, chat.buyer.token, { body: 'x' });
    const { fake } = delivery(0);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const broken = { ...fake, queue: { send: () => Promise.reject(new Error('away')) } };
    await expect(announceMessage(broken, message, chat.seller.id)).resolves.toBeUndefined();
  });
});

describe('queue notifications', () => {
  it('says who has written and nothing of what', async () => {
    const chat = await startChat(prisma);
    const [phone, tablet] = [await register(chat.seller), await register(chat.seller)];
    await register(chat.buyer);
    const text = await send(chat.id, chat.buyer.token, { body: 'Tajný text' });
    const photo = await send(chat.id, chat.buyer.token, {
      imageKey: await imageKeyOf(chat.id, chat.buyer.token),
    });
    const expo = fakeExpo();
    const job = { kind: 'message', recipientId: chat.seller.id };
    const result = await deliver(expo.sender, [
      { ...job, messageId: text.id },
      { ...job, messageId: photo.id },
    ]);
    expect(result.explicitAcks).toEqual(['0', '1']);
    const sent = expo.requests.flat();
    expect(new Set(sent.map(({ to }) => to))).toEqual(new Set([phone, tablet]));
    expect(new Set(sent.map(({ title }) => title))).toEqual(
      new Set(['Nová zpráva od Jana Testovací', 'Jana Testovací poslal(a) fotku']),
    );
    for (const { data } of sent) expect(data).toEqual({ type: 'message.created', conversationId: chat.id });
    expect(JSON.stringify(sent)).not.toContain('Tajný');
  });

  it('is silent about what has been read, hidden or is not there', async () => {
    const chat = await startChat(prisma);
    await register(chat.seller);
    const [read, hidden] = [
      await send(chat.id, chat.buyer.token, { body: '1' }),
      await send(chat.id, chat.buyer.token, { body: '2' }),
    ];
    await system(async (tx) => {
      await tx.message.update({ where: { id: read.id }, data: { readAt: new Date() } });
      await tx.message.update({ where: { id: hidden.id }, data: { hiddenAt: new Date() } });
    });
    const expo = fakeExpo();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const jobs = [read.id, hidden.id, crypto.randomUUID()].map((messageId) => ({
      kind: 'message',
      messageId,
      recipientId: chat.seller.id,
    }));
    const result = await deliver(expo.sender, [...jobs, { kind: 'nonsense' }]);
    expect(result.explicitAcks).toHaveLength(4);
    expect(expo.requests).toEqual([]);
  });

  it('tells the seller how the check has ended, once per result', async () => {
    const seller = await signedIn(prisma);
    await register(seller);
    const { listing, check } = await createInReview(prisma, seller.id);
    const job = (status: string) => ({ kind: 'ai_check', aiCheckId: check.id, status });
    const expo = fakeExpo();
    await deliver(expo.sender, [job('needs_review')]);
    await system(async (tx) => {
      await tx.aiCheck.update({ where: { id: check.id }, data: { status: 'reviewed' } });
      await tx.listing.update({ where: { id: listing.id }, data: { status: 'rejected' } });
    });
    // The first one again, late: it is no longer true.
    await deliver(expo.sender, [job('needs_review'), job('reviewed')]);
    const sent = expo.requests.flat();
    expect(sent.map(({ title }) => title)).toEqual([
      expect.stringMatching(/^Inzerát .+ čeká na ruční kontrolu$/),
      expect.stringMatching(/^Inzerát .+ neprošel kontrolou$/),
    ]);
    expect(sent[0]?.data).toEqual({ type: 'ai_check.updated', listingId: listing.id });
  });

  it('tells a seller how their payout has ended, and not a digit of the account', async () => {
    const seller = await signedIn(prisma);
    await register(seller);
    const { payoutId } = await system(async (tx) => {
      const { id } = await tx.payoutRequest.create({
        data: {
          userId: seller.id,
          amountCzk: 2_000,
          status: 'requested',
          ibanSnapshotEncrypted: 'v1:test:test',
          ibanLast4: '5399',
          accountHolder: 'Test',
          idempotencyKey: crypto.randomUUID(),
        },
      });
      return { payoutId: id };
    });
    const job = (status: string) => ({ kind: 'payout', payoutId, status });
    const expo = fakeExpo();
    // Not yet true.
    await deliver(expo.sender, [job('paid')]);
    expect(expo.requests).toEqual([]);
    const now = new Date();
    await system((tx) =>
      tx.payoutRequest.update({
        where: { id: payoutId },
        data: { status: 'paid', decidedBy: seller.id, decidedAt: now, paidAt: now },
      }),
    );
    await deliver(expo.sender, [job('paid'), job('rejected')]);
    const sent = expo.requests.flat();
    expect(sent).toHaveLength(1);
    expect(sent[0]?.title).toMatch(/^Výplata 2\s000\sKč byla odeslána$/);
    expect(sent[0]?.data).toEqual({ type: 'payout.updated' });
    expect(JSON.stringify(sent)).not.toContain('5399');
  });

  it('asks Expo for at most 100 at a time and never splits one message', async () => {
    const chat = await startChat(prisma);
    for (let n = 0; n < 3; n += 1) await register(chat.seller);
    const { id: messageId } = await send(chat.id, chat.buyer.token, { body: 'x' });
    const expo = fakeExpo();
    const job = { kind: 'message', messageId, recipientId: chat.seller.id };
    await deliver(expo.sender, Array<unknown>(50).fill(job));
    expect(expo.requests.map((request) => request.length)).toEqual([99, 51]);
  });

  it('tries again only what was not sent', async () => {
    const chat = await startChat(prisma);
    for (let n = 0; n < 3; n += 1) await register(chat.seller);
    const { id: messageId } = await send(chat.id, chat.buyer.token, { body: 'x' });
    const { sender } = fakeExpo();
    let requests = 0;
    const flaky: PushSender = {
      ...sender,
      send(messages) {
        requests += 1;
        return requests === 1 ? sender.send(messages) : Promise.reject(new PushUnavailableError('http 503'));
      },
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const job = { kind: 'message', messageId, recipientId: chat.seller.id };
    const result = await deliver(flaky, Array<unknown>(50).fill(job));
    expect(result.explicitAcks).toHaveLength(33);
    expect(result.retryMessages).toHaveLength(17);
  });

  it('leaves out devices nobody has used for longer than a session lives', async () => {
    const chat = await startChat(prisma);
    const token = await register(chat.seller);
    await system((tx) =>
      tx.pushToken.update({
        where: { token },
        data: { lastSeenAt: new Date(Date.now() - 31 * 24 * 60 * 60_000) },
      }),
    );
    const { id: messageId } = await send(chat.id, chat.buyer.token, { body: 'x' });
    const expo = fakeExpo();
    await deliver(expo.sender, [{ kind: 'message', messageId, recipientId: chat.seller.id }]);
    expect(expo.requests).toEqual([]);
  });

  it('keeps every message while the database is away, and logs nothing of the error but its class', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'error').mockImplementation((line) => lines.push(String(line)));
    const id = crypto.randomUUID();
    const batch = createMessageBatch('notifications', [
      {
        id: '0',
        timestamp: new Date(),
        attempts: 1,
        body: { kind: 'message', messageId: id, recipientId: id },
      },
    ]);
    const away = { ...env, HYPERDRIVE: { connectionString: 'postgresql://nobody:x@127.0.0.1:1/none' } };
    await worker.queue(batch, away as Env);
    const { explicitAcks, retryBatch } = await getQueueResult(batch, createExecutionContext());
    expect(explicitAcks).toEqual([]);
    expect(retryBatch.retry).toBe(true);
    expect(lines).toHaveLength(1);
    const Line = z.strictObject({
      level: z.literal('error'),
      event: z.literal('queue_failed'),
      queue: z.literal('notifications'),
      count: z.literal(1),
      errorName: z.string().regex(/^\w+$/),
      // Prisma gives a refused connection a code only on some of the runtimes.
      errorCode: z
        .string()
        .regex(/^[\w<]+$/)
        .optional(),
    });
    expect(Line.safeParse(JSON.parse(lines[0] ?? '')).error).toBeUndefined();
  });

  it('sends nothing out of the machine in development', async () => {
    const chat = await startChat(prisma);
    await register(chat.seller);
    const { id: messageId } = await send(chat.id, chat.buyer.token, { body: 'x' });
    const network = vi.spyOn(globalThis, 'fetch');
    const body = { kind: 'message', messageId, recipientId: chat.seller.id };
    const batch = createMessageBatch('notifications-preview', [
      { id: '0', timestamp: new Date(), attempts: 1, body },
    ]);
    await worker.queue(batch, env);
    expect((await getQueueResult(batch, createExecutionContext())).explicitAcks).toEqual(['0']);
    expect(network).not.toHaveBeenCalled();
  });
});

describe('a phone without the app', () => {
  const GONE: PushStatus = { status: 'error', details: { error: 'DeviceNotRegistered' } };
  const minutes = (n: number) => new Date(Date.now() + n * 60_000);

  async function sentTo(answer: PushStatus) {
    const chat = await startChat(prisma);
    const token = await register(chat.seller);
    const { id: messageId } = await send(chat.id, chat.buyer.token, { body: 'x' });
    const expo = fakeExpo(() => answer);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await deliver(expo.sender, [{ kind: 'message', messageId, recipientId: chat.seller.id }]);
    const check = (now: Date) => checkPushReceipts({ prisma, cache: env.CACHE, sender: expo.sender }, now);
    return { ...expo, token, check, seller: chat.seller };
  }
  const waiting = async () => (await env.CACHE.list({ prefix: RECEIPTS_PREFIX })).keys.length;

  it('is switched off when Expo knows right away', async () => {
    const { token } = await sentTo(GONE);
    expect((await rowOf(token))?.disabledAt).not.toBeNull();
    expect(await waiting()).toBe(0);
  });

  it('is switched off by the receipt, asked for after a quarter of an hour', async () => {
    const ticket = crypto.randomUUID();
    const { token, receipts, check } = await sentTo({ status: 'ok', id: ticket });
    const [key] = (await env.CACHE.list({ prefix: RECEIPTS_PREFIX })).keys;
    expect(await env.CACHE.get(key?.name ?? '')).not.toContain('PushToken');
    receipts.set(ticket, GONE);
    await check(minutes(10));
    expect((await rowOf(token))?.disabledAt).toBeNull();
    await check(minutes(16));
    expect((await rowOf(token))?.disabledAt).not.toBeNull();
    expect(await waiting()).toBe(0);
  });

  it('stays on when it has registered again in the meantime', async () => {
    const ticket = crypto.randomUUID();
    const { token, receipts, check, seller } = await sentTo({ status: 'ok', id: ticket });
    await register(seller, token);
    receipts.set(ticket, GONE);
    await check(minutes(16));
    expect((await rowOf(token))?.disabledAt).toBeNull();
  });

  it('is asked about again while the receipt is missing, but not forever', async () => {
    const { check, token } = await sentTo({ status: 'ok', id: crypto.randomUUID() });
    await check(minutes(16));
    expect(await waiting()).toBe(1);
    await check(minutes(121));
    expect(await waiting()).toBe(0);
    expect((await rowOf(token))?.disabledAt).toBeNull();
  });
});
