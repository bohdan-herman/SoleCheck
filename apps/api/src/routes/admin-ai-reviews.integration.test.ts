import {
  AdminAiReviewItem,
  AdminAiReviewsPage,
  AiCheck,
  ApiErrorBody,
  ListingDetail,
} from '@solecheck/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { callApi } from '../test/api.ts';
import { apiJson, randomIp } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing, createInReview } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';

/** plan.md M3.7: who may review, one decision per check whoever is faster, and what it leaves behind. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

const LIST = '/admin/ai-reviews';
const ITEM = '/admin/ai-reviews/{aiCheckId}';
const DECISION = `${ITEM}/decision`;

let seller: Person;
let admin: Person;
let otherAdmin: Person;
beforeAll(async () => {
  [seller, admin, otherAdmin] = await Promise.all([
    signedIn(prisma),
    signedIn(prisma, { role: 'admin' }),
    signedIn(prisma, { role: 'admin' }),
  ]);
});

const get = (path: string, token?: string) =>
  apiJson(path, undefined, { method: 'GET', ...(token === undefined ? {} : { token }) });

type Sent = { token?: string; key?: string | null };
function decide(aiCheckId: string, body: unknown, { token = admin.token, key }: Sent = {}) {
  return callApi(`/api/v1/admin/ai-reviews/${aiCheckId}/decision`, {
    method: 'POST',
    headers: {
      'cf-connecting-ip': randomIp(),
      'content-type': 'application/json',
      authorization: `Bearer ${token}`,
      ...(key === null ? {} : { 'idempotency-key': key ?? crypto.randomUUID() }),
    },
    body: JSON.stringify(body),
  });
}

/** The body of a response that has to match api.yaml. */
async function bodyOf(res: Response, method: string, path: string, status = 200): Promise<unknown> {
  expect(res.status).toBe(status);
  const body: unknown = await res.json();
  expect(validateAgainst(responseSchemaPointer(method, path, status), body)).toEqual([]);
  return body;
}
async function errorOf(res: Response) {
  const { error } = ApiErrorBody.parse(await res.json());
  return { status: res.status, code: error.code, message: error.message };
}

const stateOf = (listingId: string) =>
  withSystemContext(prisma, async (tx) => ({
    listing: await tx.listing.findUniqueOrThrow({ where: { id: listingId } }),
    checks: await tx.aiCheck.findMany({ where: { listingId } }),
  }));
const auditOf = (targetId: string) =>
  withSystemContext(prisma, async (tx) => {
    // Only admins read the log, the system context as well.
    await tx.$executeRaw`select set_config('app.user_id', ${admin.id}, true), set_config('app.role', 'admin', true)`;
    return tx.auditLog.findMany({ where: { targetType: 'ai_check', targetId } });
  });

/** Walks the queue until it has seen `wanted`: other tests leave their own checks in it. */
async function queueUntil(wanted: readonly string[], limit = 50) {
  const seen: AdminAiReviewsPage['items'] = [];
  let cursor: string | null = null;
  do {
    const query = `limit=${limit}${cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`;
    const page = AdminAiReviewsPage.parse(
      await bodyOf(await get(`${LIST}?${query}`, admin.token), 'get', LIST),
    );
    seen.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null && !wanted.every((id) => seen.some(({ aiCheck }) => aiCheck.id === id)));
  return seen;
}

describe('who may review', () => {
  it('lets in only an admin, everywhere', async () => {
    const { check, listing } = await createInReview(prisma, seller.id);
    const requests = (token?: string) => [
      get(LIST, token),
      get(`${LIST}/${check.id}`, token),
      decide(check.id, { decision: 'approve' }, { token: token ?? 'nobody' }),
    ];
    for (const res of await Promise.all(requests(seller.token))) {
      expect(await errorOf(res)).toMatchObject({ status: 403, code: 'forbidden' });
    }
    for (const res of await Promise.all(requests())) {
      expect(await errorOf(res)).toMatchObject({ status: 401, code: 'unauthenticated' });
    }
    expect((await stateOf(listing.id)).listing.status).toBe('checking');
  });

  it('stops being an admin with the next request', async () => {
    const former = await signedIn(prisma, { role: 'admin' });
    expect((await get(LIST, former.token)).status).toBe(200);
    await withSystemContext(prisma, (tx) =>
      tx.user.update({ where: { id: former.id }, data: { role: 'customer' } }),
    );
    expect((await get(LIST, former.token)).status).toBe(403);
  });
});

describe('GET /admin/ai-reviews', () => {
  it('lists what waits, the oldest first, through pages without gaps', async () => {
    const at = Date.parse('2024-01-01T00:00:00Z') + Math.floor(Math.random() * 1e9);
    const owner = await signedIn(prisma);
    // All of one moment: the id has to decide between them.
    const checks = [];
    for (let n = 0; n < 3; n += 1) {
      checks.push((await createInReview(prisma, owner.id, { createdAt: new Date(at) })).check.id);
    }
    const later = (await createInReview(prisma, owner.id, { createdAt: new Date(at + 1) })).check.id;
    const expected = [...checks.sort(), later];
    const seen = (await queueUntil(expected, 2)).map(({ aiCheck }) => aiCheck.id);
    expect(seen.filter((id) => expected.includes(id))).toEqual(expected);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it('shows the admin all the numbers, the answer of the model, the pair and its seller', async () => {
    const owner = await signedIn(prisma);
    const { listing: published } = await createActiveListing(prisma, owner.id);
    const { check, listing } = await createInReview(prisma, owner.id, {
      createdAt: new Date('2023-05-05T00:00:00Z'),
      defects: [{ code: 'toe_crease', label_cs: 'Fake přehyb', angle: 'toe', severity: 'minor' }],
      details: {
        angle_checks: [{ angle: 'side', status: 'warn', note_cs: 'Podezřelé švy' }],
        label_sku_read: 'XX9999-001',
        summary_cs: 'Pravděpodobně padělek.',
      },
      rawOutput: { verdict: 'suspicious' },
    });
    const item = (await queueUntil([check.id])).find(({ aiCheck }) => aiCheck.id === check.id);
    expect(item).toMatchObject({
      aiCheck: {
        status: 'needs_review',
        authenticityPct: 71.25,
        conditionScore: 6,
        reviewReason: 'low_authenticity',
        labelSkuRead: 'XX9999-001',
        summaryCs: 'Pravděpodobně padělek.',
        defects: [{ code: 'toe_crease', labelCs: 'Fake přehyb' }],
        rawOutput: { verdict: 'suspicious' },
      },
      listing: { id: listing.id, status: 'checking', aiCard: null, isOwn: false },
      seller: { id: owner.id },
      sellerStats: { listings: 2, rejected: 0 },
    });
    expect(item?.listing.photos).toHaveLength(6);
    expect(item?.listing.otherSizes.map(({ listingId }) => listingId)).not.toContain(published.id);

    // AD2 asks for the same by id.
    const detail = AdminAiReviewItem.parse(
      await bodyOf(await get(`${LIST}/${check.id}`, admin.token), 'get', ITEM),
    );
    expect(detail).toEqual(item);
  });

  it('refuses a foreign cursor and an unknown check', async () => {
    expect((await get(`${LIST}?cursor=abc`, admin.token)).status).toBe(400);
    expect((await get(`${LIST}/${crypto.randomUUID()}`, admin.token)).status).toBe(404);
    expect((await get(`${LIST}/not-an-id`, admin.token)).status).toBe(404);
    expect((await decide(crypto.randomUUID(), { decision: 'approve' })).status).toBe(404);
  });
});

describe('POST /admin/ai-reviews/{id}/decision', () => {
  it('approves with corrections and publishes the listing', async () => {
    const { check, listing } = await createInReview(prisma, seller.id, {
      defects: [{ code: 'other', label_cs: 'Skvrna', angle: 'side', severity: 'major' }],
    });
    const res = await decide(check.id, {
      decision: 'approve',
      authenticityPct: 95.5,
      conditionScore: 8,
      defects: [{ code: 'toe_crease', labelCs: 'Přehyb', angle: 'toe', severity: 'minor' }],
    });
    expect(AiCheck.parse(await bodyOf(res, 'post', DECISION))).toMatchObject({
      status: 'reviewed',
      verdict: 'ok',
      authenticityPct: 95.5,
      reviewedByHuman: true,
    });

    const detail = ListingDetail.parse(await (await get(`/listings/${listing.id}`)).json());
    expect(detail).toMatchObject({
      status: 'active',
      aiCard: {
        aiCheckId: check.id,
        authenticityPct: 95.5,
        conditionScore: 8,
        verdict: 'ok',
        reviewedByHuman: true,
        defects: [{ code: 'toe_crease', angle: 'toe', severity: 'minor' }],
      },
    });
    expect(detail.publishedAt).not.toBeNull();
    const { listing: row, checks } = await stateOf(listing.id);
    expect(row).toMatchObject({ aiConditionScore: 8, currentAiCheckId: check.id, version: 2 });
    expect(checks[0]).toMatchObject({ reviewedBy: admin.id, reviewNote: null });
    expect(checks[0]?.reviewedAt).not.toBeNull();
    expect(await auditOf(check.id)).toMatchObject([
      {
        actorId: admin.id,
        action: 'ai_check.review',
        data: {
          decision: 'approve',
          listingId: listing.id,
          reviewReason: 'low_authenticity',
          corrected: ['authenticityPct', 'conditionScore', 'defects'],
        },
      },
    ]);
  });

  it('publishes a pair the AI has given up on, without a card', async () => {
    const { check, listing } = await createInReview(prisma, seller.id, {
      reviewReason: 'ai_failed',
      verdict: null,
      authenticityPct: null,
      conditionScore: null,
    });
    // One number is not a card either.
    expect((await decide(check.id, { decision: 'approve', conditionScore: 8 })).status).toBe(200);
    const detail = ListingDetail.parse(await (await get(`/listings/${listing.id}`)).json());
    expect(detail).toMatchObject({ status: 'active', aiCard: null });
    expect((await stateOf(listing.id)).listing).toMatchObject({
      aiConditionScore: null,
      aiAuthenticityPct: null,
    });
  });

  it('rejects with a reason, which its seller then reads', async () => {
    const owner = await signedIn(prisma);
    const { check, listing } = await createInReview(prisma, owner.id);
    const note = 'Štítek není čitelný.';
    const res = await decide(check.id, { decision: 'reject', note: `  ${note} ` });
    // The verdict stays what the AI said.
    expect(await bodyOf(res, 'post', DECISION)).toMatchObject({ status: 'reviewed', verdict: 'suspicious' });
    const own = ListingDetail.parse(await (await get(`/listings/${listing.id}`, owner.token)).json());
    expect(own).toMatchObject({ status: 'rejected', aiCard: null, latestAiCheck: { reviewNote: note } });
    expect((await get(`/listings/${listing.id}`)).status).toBe(404);

    const [entry] = await auditOf(check.id);
    expect(entry?.data).toMatchObject({ decision: 'reject', corrected: [] });
    expect(JSON.stringify(entry)).not.toContain('Štítek');

    // The next review knows about it, even after the seller has started over.
    await apiJson(`/listings/${listing.id}/reopen`, undefined, { method: 'POST', token: owner.token });
    const next = await createInReview(prisma, owner.id);
    const item = AdminAiReviewItem.parse(await (await get(`${LIST}/${next.check.id}`, admin.token)).json());
    expect(item.sellerStats).toEqual({ listings: 2, rejected: 1 });
  });

  it.each([
    ['no reason', { decision: 'reject' }],
    ['a blank reason', { decision: 'reject', note: '   ' }],
    ['a reason too long', { decision: 'reject', note: 'a'.repeat(1001) }],
    ['a score out of range', { decision: 'approve', conditionScore: 11 }],
    ['an unknown field', { decision: 'approve', verdict: 'ok' }],
    ['no decision', {}],
  ])('refuses %s and changes nothing', async (_, body) => {
    const { check, listing } = await createInReview(prisma, seller.id);
    expect(await errorOf(await decide(check.id, body))).toMatchObject({
      status: 400,
      code: 'validation_failed',
    });
    expect((await stateOf(listing.id)).listing.status).toBe('checking');
  });

  it('remembers a rejection after the seller has deleted the listing, once per listing', async () => {
    const person = await signedIn(prisma);
    const { listing, check } = await createInReview(prisma, person.id);
    await decide(check.id, { decision: 'reject', note: 'Ne.' });
    const [entry] = await auditOf(check.id);
    expect(entry?.data).toMatchObject({ listingId: listing.id, sellerId: person.id });

    // The same listing, back in review and rejected again.
    const again = await withSystemContext(prisma, async (tx) => {
      await tx.listing.update({ where: { id: listing.id }, data: { status: 'draft' } });
      await tx.listing.update({ where: { id: listing.id }, data: { status: 'checking' } });
      return tx.aiCheck.create({
        data: {
          listingId: listing.id,
          status: 'needs_review',
          reviewReason: 'ai_failed',
          modelVersion: check.modelVersion,
          modelId: check.modelId,
        },
      });
    });
    expect((await decide(again.id, { decision: 'reject', note: 'Stále ne.' })).status).toBe(200);
    const other = await createInReview(prisma, person.id);
    const stats = async () =>
      AdminAiReviewItem.parse(await bodyOf(await get(`${LIST}/${other.check.id}`, admin.token), 'get', ITEM))
        .sellerStats;
    expect(await stats()).toEqual({ listings: 2, rejected: 1 });

    const removed = await apiJson(`/listings/${listing.id}`, undefined, {
      method: 'DELETE',
      token: person.token,
    });
    expect(removed.status).toBe(204);
    expect(await stats()).toEqual({ listings: 1, rejected: 1 });
  });

  it('decides only a check that waits for it', async () => {
    const { check } = await createActiveListing(prisma, seller.id);
    expect(await errorOf(await decide(check.id, { decision: 'reject', note: 'Ne.' }))).toMatchObject({
      status: 409,
      code: 'invalid_state',
    });
  });
});

describe('Idempotency-Key', () => {
  it('is required and must be a UUID', async () => {
    const { check } = await createInReview(prisma, seller.id);
    for (const key of [null, 'abc']) {
      expect((await decide(check.id, { decision: 'approve' }, { key })).status).toBe(400);
    }
  });

  it('answers a repeated decision the same and does it once', async () => {
    const { check, listing } = await createInReview(prisma, seller.id);
    const key = crypto.randomUUID();
    const body = { decision: 'approve', conditionScore: 7 };
    const answers = await Promise.all([1, 2, 3].map(() => decide(check.id, body, { key })));
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    const bodies = await Promise.all(answers.map((res) => res.json()));
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[2]).toEqual(bodies[0]);
    expect(await auditOf(check.id)).toHaveLength(1);
    expect((await stateOf(listing.id)).listing.version).toBe(2);
  });

  it('refuses the same key for another decision or another check', async () => {
    const first = await createInReview(prisma, seller.id);
    const second = await createInReview(prisma, seller.id);
    const key = crypto.randomUUID();
    expect((await decide(first.check.id, { decision: 'approve' }, { key })).status).toBe(200);
    for (const res of [
      await decide(first.check.id, { decision: 'reject', note: 'Ne.' }, { key }),
      await decide(second.check.id, { decision: 'approve' }, { key }),
    ]) {
      expect(await errorOf(res)).toMatchObject({ status: 422, code: 'idempotency_mismatch' });
    }
    expect((await stateOf(second.listing.id)).listing.status).toBe('checking');
    // Keys belong to their user: somebody else's equal key is another request.
    const res = await decide(second.check.id, { decision: 'approve' }, { key, token: otherAdmin.token });
    expect(res.status).toBe(200);
  });

  it('forgets a refused attempt, so the same key can be tried again', async () => {
    const { check } = await createActiveListing(prisma, seller.id);
    const key = crypto.randomUUID();
    for (let n = 0; n < 2; n += 1) {
      expect((await decide(check.id, { decision: 'approve' }, { key })).status).toBe(409);
    }
  });
});

describe('two administrators at once', () => {
  it('lets exactly one decide; the other learns that it is done', async () => {
    for (let round = 0; round < 5; round += 1) {
      const { check, listing } = await createInReview(prisma, seller.id);
      const [approval, rejection] = await Promise.all([
        decide(check.id, { decision: 'approve' }),
        decide(check.id, { decision: 'reject', note: 'Nesouhlasí.' }, { token: otherAdmin.token }),
      ]);
      const [winner, loser] = approval.status === 200 ? [approval, rejection] : [rejection, approval];
      expect(winner.status).toBe(200);
      expect(await errorOf(loser)).toEqual({
        status: 409,
        code: 'invalid_state',
        message: 'Tuto kontrolu už vyřídil jiný administrátor',
      });
      const state = await stateOf(listing.id);
      expect(state.listing.status).toBe(approval.status === 200 ? 'active' : 'rejected');
      expect(state.listing.version).toBe(2);
      expect(state.checks[0]?.reviewedBy).toBe(approval.status === 200 ? admin.id : otherAdmin.id);
      expect(await auditOf(check.id)).toHaveLength(1);
    }
  });
});
