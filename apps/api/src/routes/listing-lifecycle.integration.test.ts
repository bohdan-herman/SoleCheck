import { AiCheck, ApiErrorBody, ListingDetail } from '@solecheck/contracts';
import { createScheduledController } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import worker from '../index.ts';
import { withRequestContext, withSystemContext, type RequestActor } from '../server/db/request-context.ts';
import { submitListing } from '../server/listings/submit.ts';
import { visibilityCacheKey } from '../server/media/visibility.ts';
import { apiJson } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import { addAllPhotos, createActiveListing, createDraft, createMarketplace } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';

/** plan.md M3.4: submit, unsubmit, withdraw, reopen, their limits and their races. */
const prisma = testPrisma(4);
afterAll(() => prisma.$disconnect());
afterEach(() => {
  vi.restoreAllMocks();
});

type Action = 'submit' | 'unsubmit' | 'withdraw' | 'reopen';

const act = (action: Action, id: string, token?: string) =>
  apiJson(`/listings/${id}/${action}`, undefined, {
    method: 'POST',
    ...(token === undefined ? {} : { token }),
  });

async function errorOf(res: Response) {
  return `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
}

async function listingOf(res: Response, action: Action) {
  expect(res.status).toBe(200);
  const body: unknown = await res.json();
  expect(
    validateAgainst(responseSchemaPointer('post', `/listings/{listingId}/${action}`, 200), body),
  ).toEqual([]);
  return ListingDetail.parse(body);
}

const rowOf = (id: string) =>
  withSystemContext(prisma, (tx) =>
    tx.listing.findUniqueOrThrow({
      where: { id },
      include: { aiChecks: { orderBy: { createdAt: 'desc' } } },
    }),
  );

const system = <T>(fn: Parameters<typeof withSystemContext<T>>[1]) => withSystemContext(prisma, fn);

let seller: Person;
let stranger: Person;
beforeAll(async () => {
  [seller, stranger] = await Promise.all([signedIn(prisma), signedIn(prisma)]);
});

/** A complete draft of somebody new, so nobody's hourly budget reaches into another test. */
async function readyDraft() {
  const person = await signedIn(prisma);
  const { id } = await createDraft(prisma, person.id);
  await addAllPhotos(prisma, id);
  return { ...person, listingId: id };
}

const asActor = (userId: string): RequestActor => ({ kind: 'user', userId, role: 'customer' });
const LIMITS = { modelId: 'mock', modelVersion: 'mock-p1', dailyCap: 1_000_000 };

describe('POST /listings/{listingId}/submit', () => {
  it('moves the draft to checking, queues a check and sends its message', async () => {
    const send = vi.spyOn(env.AI_CHECKS_QUEUE, 'sendBatch');
    const { token, listingId } = await readyDraft();
    const res = await act('submit', listingId, token);
    expect(res.status).toBe(202);
    const body: unknown = await res.json();
    const pointer = responseSchemaPointer('post', '/listings/{listingId}/submit', 202);
    expect(validateAgainst(pointer, body)).toEqual([]);
    const check = AiCheck.parse(body);
    expect(check).toMatchObject({ listingId, status: 'queued', attempts: 0, authenticityPct: null });

    const row = await rowOf(listingId);
    expect(row).toMatchObject({ status: 'checking', version: 2 });
    expect(row.aiChecks).toMatchObject([{ id: check.id, status: 'queued', modelVersion: 'mock-p1' }]);
    expect(send).toHaveBeenCalledExactlyOnceWith([{ body: { aiCheckId: check.id, listingId } }]);
  });

  it('answers 422 photos_incomplete with fewer than six photos', async () => {
    const { token, listingId } = await readyDraft();
    await system((tx) => tx.listingPhoto.deleteMany({ where: { listingId, angle: 'box' } }));
    expect(await errorOf(await act('submit', listingId, token))).toBe('422 photos_incomplete');
    expect(await rowOf(listingId)).toMatchObject({ status: 'draft', aiChecks: [] });
  });

  it.each(['sizeEu', 'condition', 'priceCzk'])('answers 422 listing_incomplete without %s', async (field) => {
    const { token, listingId } = await readyDraft();
    await system((tx) => tx.listing.update({ where: { id: listingId }, data: { [field]: null } }));
    expect(await errorOf(await act('submit', listingId, token))).toBe('422 listing_incomplete');
  });

  it('answers 409 the second time, and accepts exactly one of several at once', async () => {
    const { token, listingId } = await readyDraft();
    const results = await Promise.all([1, 2, 3, 4].map(() => act('submit', listingId, token)));
    expect(results.map((res) => res.status).sort()).toEqual([202, 409, 409, 409]);
    expect(await errorOf(await act('submit', listingId, token))).toBe('409 invalid_state');
    expect((await rowOf(listingId)).aiChecks).toHaveLength(1);
  });

  it('needs a session, a confirmed e-mail and an own listing', async () => {
    const { id } = await createDraft(prisma, seller.id);
    expect(await errorOf(await act('submit', id))).toBe('401 unauthenticated');
    expect(await errorOf(await act('submit', id, stranger.token))).toBe('404 not_found');
    const unverified = await signedIn(prisma, { emailVerified: false });
    const own = await createDraft(prisma, unverified.id);
    expect(await errorOf(await act('submit', own.id, unverified.token))).toBe('403 email_not_verified');
  });

  it('allows 20 checks an hour per seller, also when the listings are gone', async () => {
    const { id, token, listingId } = await readyDraft();
    await system((tx) =>
      tx.auditLog.createMany({
        data: Array.from({ length: 20 }, (_, i) => ({
          actorId: id,
          action: 'ai_check.submit',
          targetType: 'listing',
          targetId: crypto.randomUUID(),
          createdAt: new Date(Date.now() - (50 - i) * 60_000),
        })),
      }),
    );
    const res = await act('submit', listingId, token);
    expect(await errorOf(res.clone())).toBe('429 rate_limited');
    const retryAfter = Number(res.headers.get('retry-after'));
    expect(retryAfter).toBeGreaterThan(9 * 60);
    expect(retryAfter).toBeLessThanOrEqual(10 * 60);
    expect(await rowOf(listingId)).toMatchObject({ status: 'draft', aiChecks: [] });
  });

  it('answers 429 ai_daily_cap once the day is spent for everyone', async () => {
    const { id, listingId } = await readyDraft();
    const submit = (dailyCap: number) =>
      withRequestContext(prisma, asActor(id), (tx) =>
        submitListing(tx, id, listingId, { ...LIMITS, dailyCap }),
      );
    await expect(submit(0)).rejects.toMatchObject({ status: 429, code: 'ai_daily_cap' });
    const error: unknown = await submit(0).catch((reason: unknown) => reason);
    expect(error).toMatchObject({ retryAfterSeconds: expect.any(Number) as number });
    const { retryAfterSeconds } = error as { retryAfterSeconds: number };
    expect(retryAfterSeconds).toBeGreaterThan(0);
    expect(retryAfterSeconds).toBeLessThanOrEqual(25 * 3600);
  });

  it('never exceeds the daily cap when sellers submit at the same time', async () => {
    const drafts = await Promise.all([1, 2, 3, 4].map(() => readyDraft()));
    const today = await system(
      (tx) => tx.$queryRaw<{ today: number }[]>`select today from app.ai_submit_usage(${seller.id}::uuid)`,
    );
    const dailyCap = (today[0]?.today ?? 0) + 2;
    const results = await Promise.allSettled(
      drafts.map(({ id, listingId }) =>
        withRequestContext(prisma, asActor(id), (tx) =>
          submitListing(tx, id, listingId, { ...LIMITS, dailyCap }),
        ),
      ),
    );
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(2);
  });
});

describe('app.ai_submit_usage (migration 0005)', () => {
  it('gives numbers to a seller who may read neither the audit log nor act as the system', async () => {
    const { id } = await signedIn(prisma);
    await withRequestContext(prisma, asActor(id), async (tx) => {
      const [usage] = await tx.$queryRaw<Record<string, number | null>[]>`
        select * from app.ai_submit_usage(${id}::uuid)`;
      expect(usage).toMatchObject({ seller_last_hour: 0, seller_retry_after: null });
      expect(await tx.auditLog.findMany()).toEqual([]);
      expect(await tx.$queryRaw`select app.is_system() as system`).toEqual([{ system: false }]);
    });
  });
});

describe('a message that never reached the queue', () => {
  it('is no error for the seller, and Cron sends it again after 5 minutes', async () => {
    const { token, listingId } = await readyDraft();
    const send = vi.spyOn(env.AI_CHECKS_QUEUE, 'sendBatch').mockRejectedValue(new Error('queue is down'));
    const res = await act('submit', listingId, token);
    expect(res.status).toBe(202);
    const { id: aiCheckId } = AiCheck.parse(await res.json());
    send.mockReset().mockResolvedValue({} as QueueSendBatchResponse);

    const runCron = () => worker.scheduled(createScheduledController({ cron: '*/5 * * * *' }), env);
    const resentIds = () =>
      send.mock.calls.flatMap(([messages]) =>
        [...messages].map((message) => (message.body as { aiCheckId: string }).aiCheckId),
      );
    await runCron();
    expect(resentIds()).not.toContain(aiCheckId);

    await system((tx) =>
      tx.aiCheck.update({
        where: { id: aiCheckId },
        data: { createdAt: new Date(Date.now() - 5 * 60_000 - 1_000) },
      }),
    );
    await runCron();
    expect(resentIds()).toContain(aiCheckId);

    // One that has already been tried waits for its own retry in the queue.
    send.mockClear();
    await system((tx) => tx.aiCheck.update({ where: { id: aiCheckId }, data: { attempts: 1 } }));
    await runCron();
    expect(resentIds()).not.toContain(aiCheckId);
  });
});

describe('POST /listings/{listingId}/unsubmit', () => {
  it('takes a queued listing back to the draft', async () => {
    const { token, listingId } = await readyDraft();
    await act('submit', listingId, token);
    expect(await listingOf(await act('unsubmit', listingId, token), 'unsubmit')).toMatchObject({
      status: 'draft',
      latestAiCheck: { status: 'failed' },
    });
    expect((await act('submit', listingId, token)).status).toBe(202);
  });

  it.each(['running', 'needs_review'] as const)('is too late once the check is %s', async (status) => {
    const { token, listingId } = await readyDraft();
    await act('submit', listingId, token);
    await system((tx) => tx.aiCheck.updateMany({ where: { listingId }, data: { status } }));
    expect(await errorOf(await act('unsubmit', listingId, token))).toBe('409 invalid_state');
    expect(await rowOf(listingId)).toMatchObject({ status: 'checking', aiChecks: [{ status }] });
  });

  it('either takes the listing back or loses to the consumer, never both', async () => {
    for (let round = 0; round < 8; round += 1) {
      const { token, listingId } = await readyDraft();
      await act('submit', listingId, token);
      const [res, claimed] = await Promise.all([
        act('unsubmit', listingId, token),
        system((tx) =>
          tx.aiCheck.updateMany({ where: { listingId, status: 'queued' }, data: { status: 'running' } }),
        ),
      ]);
      const row = await rowOf(listingId);
      if (res.status === 200) {
        expect(claimed.count).toBe(0);
        expect(row).toMatchObject({ status: 'draft', aiChecks: [{ status: 'failed' }] });
      } else {
        expect(res.status).toBe(409);
        expect(claimed.count).toBe(1);
        expect(row).toMatchObject({ status: 'checking', aiChecks: [{ status: 'running' }] });
      }
    }
  });
});

describe('POST /listings/{listingId}/withdraw and /reopen', () => {
  const cacheKeyOf = visibilityCacheKey;

  it('withdraws an active listing and hides its photos at once', async () => {
    const { listing } = await createActiveListing(prisma, seller.id);
    await env.CACHE.put(cacheKeyOf(listing.id), 'public');
    expect(await listingOf(await act('withdraw', listing.id, seller.token), 'withdraw')).toMatchObject({
      status: 'withdrawn',
      aiCard: null,
    });
    expect(await env.CACHE.get(cacheKeyOf(listing.id))).toBeNull();
    expect(await errorOf(await apiJson(`/listings/${listing.id}`))).toBe('404 not_found');
    expect(await errorOf(await act('withdraw', listing.id, seller.token))).toBe('409 invalid_state');
  });

  it('reopens an active listing as a draft without the old result', async () => {
    const { listing, check } = await createActiveListing(prisma, seller.id);
    await env.CACHE.put(cacheKeyOf(listing.id), 'public');
    expect(await listingOf(await act('reopen', listing.id, seller.token), 'reopen')).toMatchObject({
      status: 'draft',
      publishedAt: null,
      aiCard: null,
      latestAiCheck: { id: check.id },
    });
    expect(await rowOf(listing.id)).toMatchObject({
      currentAiCheckId: null,
      aiConditionScore: null,
      aiAuthenticityPct: null,
    });
    expect(await env.CACHE.get(cacheKeyOf(listing.id))).toBeNull();
  });

  it('reopens a withdrawn and a rejected listing, and nothing else', async () => {
    const { listing } = await createActiveListing(prisma, seller.id);
    await act('withdraw', listing.id, seller.token);
    expect(await listingOf(await act('reopen', listing.id, seller.token), 'reopen')).toMatchObject({
      status: 'draft',
    });
    expect(await errorOf(await act('reopen', listing.id, seller.token))).toBe('409 invalid_state');

    const draft = await createDraft(prisma, seller.id);
    await addAllPhotos(prisma, draft.id);
    await system((tx) => tx.listing.update({ where: { id: draft.id }, data: { status: 'checking' } }));
    expect(await errorOf(await act('reopen', draft.id, seller.token))).toBe('409 invalid_state');
    await system((tx) => tx.listing.update({ where: { id: draft.id }, data: { status: 'rejected' } }));
    expect(await listingOf(await act('reopen', draft.id, seller.token), 'reopen')).toMatchObject({
      status: 'draft',
    });
  });

  it('refuses both while somebody is paying, and allows them once the reservation has run out', async () => {
    const { listing, payment } = await createMarketplace(prisma);
    const reserve = (reservedUntil: Date) =>
      system((tx) =>
        tx.listing.update({
          where: { id: listing.id },
          data: { sellerId: seller.id, reservedPaymentId: payment.id, reservedUntil },
        }),
      );
    await reserve(new Date(Date.now() + 60_000));
    expect(await errorOf(await act('withdraw', listing.id, seller.token))).toBe('409 reserved');
    expect(await errorOf(await act('reopen', listing.id, seller.token))).toBe('409 reserved');
    expect(await rowOf(listing.id)).toMatchObject({ status: 'active' });
    await reserve(new Date(Date.now() - 1_000));
    expect((await act('withdraw', listing.id, seller.token)).status).toBe(200);
  });

  it('withdraws once, however many times it is asked at the same moment', async () => {
    const { listing } = await createActiveListing(prisma, seller.id);
    const statuses = await Promise.all(
      [1, 2, 3].map(async () => (await act('withdraw', listing.id, seller.token)).status),
    );
    expect(statuses.sort()).toEqual([200, 409, 409]);
    expect(await rowOf(listing.id)).toMatchObject({ status: 'withdrawn', version: 2 });
  });

  it("is a 404 for someone else's listing and a 401 for a guest, for every action", async () => {
    const { listing } = await createActiveListing(prisma, seller.id);
    for (const action of ['submit', 'unsubmit', 'withdraw', 'reopen'] as const) {
      expect(await errorOf(await act(action, listing.id, stranger.token)), action).toBe('404 not_found');
      expect(await errorOf(await act(action, listing.id)), action).toBe('401 unauthenticated');
    }
    expect(await rowOf(listing.id)).toMatchObject({ status: 'active', version: 1 });
  });
});
