import { ApiErrorBody, ListingDetail } from '@solecheck/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { responseSchemaPointer, validateAgainst } from '../../test/openapi.ts';
import { withRequestContext, withSystemContext } from '../server/db/request-context.ts';
import { DEFAULT_CACHE_CONTROL } from '../server/security/headers.ts';
import { apiJson, registerUser } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import {
  addAllPhotos,
  createActiveListing,
  createDraft,
  createMarketplace,
  createProduct,
  createUser,
} from '../test/fixtures.ts';

/** plan.md M2.4: who sees which listing, and what of its seller and its check. */
const prisma = testPrisma(2);
afterAll(() => prisma.$disconnect());

const get = (id: string, token?: string) =>
  apiJson(`/listings/${id}`, undefined, token === undefined ? {} : { token });

async function detail(id: string, token?: string) {
  const res = await get(id, token);
  expect(res.status).toBe(200);
  const body: unknown = await res.json();
  expect(validateAgainst(responseSchemaPointer('get', '/listings/{listingId}', 200), body)).toEqual([]);
  return ListingDetail.parse(body);
}

async function expectNotFound(res: Response) {
  expect(res.status).toBe(404);
  expect(ApiErrorBody.parse(await res.json()).error).toMatchObject({ code: 'not_found' });
}

async function registered(role: 'customer' | 'admin' = 'customer') {
  const { token, session } = await registerUser();
  if (role === 'admin') {
    await withSystemContext(prisma, (tx) =>
      tx.user.update({ where: { id: session.user.id }, data: { role } }),
    );
  }
  return { token, id: session.user.id };
}

describe('GET /listings/{listingId}', () => {
  let seller: { token: string; id: string };
  let stranger: { token: string; id: string };
  let admin: { token: string; id: string };

  beforeAll(async () => {
    [seller, stranger, admin] = await Promise.all([registered(), registered(), registered('admin')]);
  });

  it('shows a published listing to a guest, with photos, the AI card and media URLs', async () => {
    const { listing, check } = await createActiveListing(prisma, seller.id, {
      description: 'Nošené dvakrát.',
    });
    const body = await detail(listing.id);
    expect(body).toMatchObject({
      id: listing.id,
      status: 'active',
      isOwn: false,
      isReserved: false,
      description: 'Nošené dvakrát.',
      aiCard: { aiCheckId: check.id, authenticityPct: 97, conditionScore: 9, reviewedByHuman: false },
    });
    expect(body.photos.map((photo) => photo.angle)).toEqual(['side', 'toe', 'heel', 'sole', 'label', 'box']);
    expect(body.photos[0]?.url).toContain('/api/v1/media/listings%2F');
    expect(body.latestAiCheck).toBeUndefined();
  });

  it('gives of the seller only the name and the year of joining', async () => {
    const { listing } = await createActiveListing(prisma, seller.id);
    await withSystemContext(prisma, (tx) =>
      tx.user.update({
        where: { id: seller.id },
        data: { phone: '+420777123456', createdAt: new Date('2024-12-31T23:30:00Z') },
      }),
    );
    const { email } = await withSystemContext(prisma, (tx) =>
      tx.user.findUniqueOrThrow({ where: { id: seller.id }, select: { email: true } }),
    );
    for (const token of [undefined, stranger.token]) {
      const res = await get(listing.id, token);
      const text = await res.text();
      // 23:30 UTC on 31 December is already 2025 in Prague.
      expect((JSON.parse(text) as { seller: unknown }).seller).toEqual({
        id: seller.id,
        name: 'Jana Testovací',
        memberSinceYear: 2025,
      });
      expect(text).not.toContain(email);
      expect(text).not.toContain('777123456');
      expect(text).not.toMatch(/"(email|phone|role|rawOutput|raw_output|reviewedBy|sellerId)"/);
    }
  });

  it.each(['draft', 'checking', 'rejected', 'withdrawn'] as const)(
    'answers 404 for a foreign listing in %s, and shows it to its seller and an admin',
    async (status) => {
      const listing =
        status === 'withdrawn'
          ? (await createActiveListing(prisma, seller.id)).listing
          : await createDraft(prisma, seller.id);
      if (status !== 'draft') {
        if (status !== 'withdrawn') {
          await addAllPhotos(prisma, listing.id);
          await withSystemContext(prisma, (tx) =>
            tx.listing.update({ where: { id: listing.id }, data: { status: 'checking' } }),
          );
        }
        await withSystemContext(prisma, (tx) =>
          tx.listing.update({ where: { id: listing.id }, data: { status } }),
        );
      }
      await expectNotFound(await get(listing.id));
      await expectNotFound(await get(listing.id, stranger.token));
      await expectNotFound(await get(listing.id, 'not-a-token'));
      expect(await detail(listing.id, seller.token)).toMatchObject({ status, isOwn: true, aiCard: null });
      expect(await detail(listing.id, admin.token)).toMatchObject({ status, isOwn: false });
      const res = await get(listing.id, seller.token);
      expect(res.headers.get('cache-control')).toBe(DEFAULT_CACHE_CONTROL);
    },
  );

  it('answers the same 404 for a missing id and for something that is no id', async () => {
    await expectNotFound(await get(crypto.randomUUID()));
    await expectNotFound(await get('not-a-uuid'));
    await expectNotFound(await get(encodeURIComponent("' or true --"), admin.token));
  });

  it('shows an empty draft to its seller', async () => {
    const product = await createProduct(prisma);
    const draft = await withSystemContext(prisma, (tx) =>
      tx.listing.create({ data: { productId: product.id, sellerId: seller.id } }),
    );
    expect(await detail(draft.id, seller.token)).toMatchObject({
      sizeEu: null,
      condition: null,
      priceCzk: null,
      photos: [],
      latestAiCheck: null,
    });
  });

  it('hides an undecided check result from the seller, not from an admin (D2-10)', async () => {
    const draft = await createDraft(prisma, seller.id);
    await addAllPhotos(prisma, draft.id);
    const check = await withSystemContext(prisma, async (tx) => {
      await tx.listing.update({ where: { id: draft.id }, data: { status: 'checking' } });
      return tx.aiCheck.create({
        data: {
          listingId: draft.id,
          status: 'needs_review',
          verdict: 'suspicious',
          authenticityPct: 41.5,
          conditionScore: 6,
          defects: [{ code: 'toe_crease', label_cs: 'Pomačkaná špička', angle: 'toe', severity: 'minor' }],
          details: {
            angle_checks: [{ angle: 'label', status: 'warn', note_cs: 'Štítek je rozmazaný' }],
            label_sku_read: 'DD1391-100',
            summary_cs: 'Podezřelé švy.',
          },
          rawOutput: { secret: 'raw model answer' },
          reviewReason: 'suspicious',
          modelVersion: 'l4scout-p1',
          modelId: '@cf/meta/llama-4-scout-17b-16e-instruct',
        },
      });
    });
    const forSeller = await get(draft.id, seller.token);
    const text = await forSeller.text();
    for (const leaked of [
      'suspicious',
      '41.5',
      'Pomačkaná',
      'rozmazaný',
      'DD1391',
      'Podezřelé',
      'raw model',
    ]) {
      expect(text).not.toContain(leaked);
    }
    expect(ListingDetail.parse(JSON.parse(text)).latestAiCheck).toMatchObject({
      id: check.id,
      status: 'needs_review',
      authenticityPct: null,
      defects: [],
    });

    const forAdmin = await detail(draft.id, admin.token);
    expect(forAdmin.latestAiCheck).toMatchObject({
      verdict: 'suspicious',
      authenticityPct: 41.5,
      defects: [{ labelCs: 'Pomačkaná špička' }],
      angleChecks: [{ angle: 'label', status: 'warn', noteCs: 'Štítek je rozmazaný' }],
      reviewReason: 'suspicious',
    });
    expect(JSON.stringify(forAdmin)).not.toContain('raw model');

    await withSystemContext(prisma, (tx) =>
      tx.aiCheck.update({
        where: { id: check.id },
        data: { status: 'reviewed', reviewNote: 'Štítek není čitelný.', reviewedAt: new Date() },
      }),
    );
    expect((await detail(draft.id, seller.token)).latestAiCheck).toMatchObject({
      status: 'reviewed',
      reviewNote: 'Štítek není čitelný.',
      reviewedByHuman: true,
    });
  });

  it('gives the texts of the model to nobody but an admin once a person has decided', async () => {
    const { listing, check } = await createActiveListing(prisma, seller.id);
    const details = {
      angle_checks: [{ angle: 'sole', status: 'warn', note_cs: 'Podrážka je sešlapaná' }],
      label_sku_read: null,
      summary_cs: 'Pár má sešlapanou podrážku.',
    };
    const change = (data: { status?: 'reviewed'; details?: typeof details }) =>
      withSystemContext(prisma, (tx) => tx.aiCheck.update({ where: { id: check.id }, data }));

    await change({ details });
    const before = await detail(listing.id, seller.token);
    expect(before.aiCard?.summaryCs).toBe(details.summary_cs);
    expect(before.latestAiCheck?.angleChecks).toMatchObject([{ noteCs: 'Podrážka je sešlapaná' }]);

    await change({ status: 'reviewed' });
    const forSeller = await detail(listing.id, seller.token);
    expect(forSeller.aiCard).toMatchObject({ summaryCs: null, reviewedByHuman: true });
    expect(forSeller.latestAiCheck).toMatchObject({
      summaryCs: null,
      angleChecks: [{ angle: 'sole', status: 'warn', noteCs: null }],
    });
    expect((await detail(listing.id, stranger.token)).aiCard?.summaryCs).toBeNull();
    expect((await detail(listing.id, admin.token)).latestAiCheck).toMatchObject({
      summaryCs: details.summary_cs,
      angleChecks: [{ noteCs: 'Podrážka je sešlapaná' }],
    });
  });

  it('does not publish a phone number read from a photo', async () => {
    const { listing, check } = await createActiveListing(prisma, seller.id);
    await withSystemContext(prisma, (tx) =>
      tx.aiCheck.update({
        where: { id: check.id },
        data: {
          details: {
            angle_checks: [{ angle: 'box', status: 'ok', note_cs: 'Na krabici je boty.example' }],
            label_sku_read: null,
            summary_cs: 'Na krabici je napsáno 777 123 456.',
          },
        },
      }),
    );
    const { aiCard, latestAiCheck } = await detail(listing.id, seller.token);
    expect([aiCard?.summaryCs, latestAiCheck?.summaryCs, latestAiCheck?.angleChecks[0]?.noteCs]).toEqual([
      null,
      null,
      null,
    ]);
  });

  it('lists other active pairs of the same model by size, without itself, drafts or other models', async () => {
    const product = await createProduct(prisma);
    const own = await createActiveListing(prisma, seller.id, { productId: product.id, sizeEu: 43 });
    const bigger = await createActiveListing(prisma, stranger.id, { productId: product.id, sizeEu: 44.5 });
    const smaller = await createActiveListing(prisma, stranger.id, { productId: product.id, sizeEu: 41 });
    await createDraft(prisma, seller.id, { productId: product.id });
    await createActiveListing(prisma, seller.id);
    const { otherSizes } = await detail(own.listing.id, seller.token);
    expect(otherSizes).toEqual([
      { listingId: smaller.listing.id, sizeEu: 41, priceCzk: 2_500, condition: 'used' },
      { listingId: bigger.listing.id, sizeEu: 44.5, priceCzk: 2_500, condition: 'used' },
    ]);
  });

  it('shows a sold pair to everyone and a pair without a complete AI result without the card', async () => {
    const { listing, order, check } = await createMarketplace(prisma);
    await withSystemContext(prisma, async (tx) => {
      await tx.aiCheck.update({
        where: { id: check.id },
        data: { status: 'reviewed', authenticityPct: null, conditionScore: null },
      });
      await tx.listing.update({
        where: { id: listing.id },
        data: { status: 'sold', soldOrderId: order.id },
      });
    });
    expect(await detail(listing.id)).toMatchObject({ status: 'sold', aiCard: null, isReserved: false });
  });
});

describe('app.public_profile (migration 0004)', () => {
  it('returns three columns and leaves the caller as restricted as before', async () => {
    const target = await createUser(prisma);
    const caller = await createUser(prisma);
    await withRequestContext(prisma, { kind: 'user', userId: caller.id, role: 'customer' }, async (tx) => {
      const rows = await tx.$queryRaw`select * from app.public_profile(${target.id}::uuid)`;
      expect(rows).toEqual([
        { id: target.id, name: target.name, member_since_year: new Date().getFullYear() },
      ]);
      expect(await tx.user.findMany({ select: { id: true } })).toEqual([{ id: caller.id }]);
      expect(await tx.$queryRaw`select app.is_system() as system`).toEqual([{ system: false }]);
      expect(await tx.$queryRaw`select * from app.public_profile(${crypto.randomUUID()}::uuid)`).toEqual([]);
    });
  });
});
