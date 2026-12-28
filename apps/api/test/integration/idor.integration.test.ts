import { ApiErrorBody } from '@solecheck/contracts';
import { env } from 'cloudflare:workers';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { API_BASE_PATH } from '../../src/server/http/paths.ts';
import { withSystemContext, type Tx } from '../../src/server/db/request-context.ts';
import { callApi } from '../../src/test/api.ts';
import { randomIp } from '../../src/test/auth.ts';
import { imageKeyOf, send, startChat } from '../../src/test/chat.ts';
import { bought } from '../../src/test/checkout.ts';
import { testPrisma } from '../../src/test/db.ts';
import {
  addAllPhotos,
  createActiveListing,
  createDraft,
  createInReview,
  createProduct,
} from '../../src/test/fixtures.ts';
import { testJpeg } from '../../src/test/jpeg.ts';
import { decide, paidPurchase, shippedDaysAgo } from '../../src/test/orders.ts';
import { signedIn, type Person } from '../../src/test/sellers.ts';
import { mockStripe, type FakeStripe } from '../../src/test/stripe.ts';
import { askForPayout, BANK_ACCOUNT, earn } from '../../src/test/wallet.ts';
import { specOperations } from '../openapi.ts';

/**
 * plan.md M8.2 (architecture.md § 10.4): somebody else's resource, by every
 * operation that has one in its path. The operations come from docs/api.yaml;
 * one without a case here fails the test. Each case ends with the owner doing
 * the very same request successfully: otherwise a 404 would prove nothing.
 */
const prisma = testPrisma(4);
const system = <T>(fn: (tx: Tx) => Promise<T>) => withSystemContext(prisma, fn);

let stripe: FakeStripe;
let seller: Person;
let buyer: Person;
let stranger: Person;
let admin: Person;

beforeAll(async () => {
  [seller, buyer, stranger, admin] = await Promise.all([
    signedIn(prisma),
    signedIn(prisma),
    signedIn(prisma),
    signedIn(prisma, { role: 'admin' }),
  ]);
});
beforeEach(() => {
  stripe = mockStripe();
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(() => prisma.$disconnect());

type Case = {
  /** Whose resource it is, or who else may do it (an admin). */
  owner: Person;
  /** By the name in the path of api.yaml. */
  params: Record<string, string>;
  body?: unknown;
  /** Names of the files of a multipart request. */
  files?: readonly ('full' | 'thumb')[];
  /** Others who know the resource well and still may not do this. */
  alsoNot?: Person[];
  /** Open to guests: api.yaml has no 401 there. */
  isOpen?: boolean;
};
type Prepare = () => Promise<Case>;

const draft = async () => (await createDraft(prisma, seller.id)).id;
async function completeDraft(): Promise<string> {
  const listingId = await draft();
  await addAllPhotos(prisma, listingId);
  return listingId;
}
/** A listing on the way through § 6.1, as the system leaves it. */
async function listingThat(status: 'withdrawn' | 'checking'): Promise<string> {
  if (status === 'checking') return (await createInReview(prisma, seller.id)).listing.id;
  const { listing } = await createActiveListing(prisma, seller.id);
  await system((tx) => tx.listing.update({ where: { id: listing.id }, data: { status } }));
  return listing.id;
}
const ofSeller = (listingId: string, rest: Partial<Case> = {}): Case => ({
  owner: seller,
  params: { listingId },
  alsoNot: [buyer, admin],
  ...rest,
});

const ofAngle = (listingId: string, rest: Partial<Case> = {}): Case =>
  ofSeller(listingId, { params: { listingId, angle: 'side' }, ...rest });

/** A photo both in the bucket and in the database. */
async function photoOfDraft(): Promise<string> {
  const listingId = await completeDraft();
  const photo = await system((tx) => tx.listingPhoto.findFirstOrThrow({ where: { listingId } }));
  await env.MEDIA.put(photo.url, testJpeg());
  return photo.url;
}

async function chat() {
  const { id, buyer: asker, seller: owner } = await startChat(prisma);
  const message = await send(id, owner.token, { body: 'Dobrý den, je volný.' });
  return { id, asker, owner, messageId: message.id };
}
async function inChat(rest: (messageId: string) => Partial<Case> = () => ({})): Promise<Case> {
  const { id, asker, messageId } = await chat();
  return { owner: asker, params: { conversationId: id }, alsoNot: [admin], ...rest(messageId) };
}

async function paidOrder(): Promise<string> {
  const { orderIds } = await paidPurchase(prisma, stripe, buyer, [[seller, 2_500]]);
  return orderIds[0] ?? '';
}
async function shippedOrder(): Promise<string> {
  const id = await paidOrder();
  expect((await decide(`/orders/${id}/ship`, seller.token)).status).toBe(200);
  await shippedDaysAgo(prisma, id, 1);
  return id;
}
async function unpaidPayment(): Promise<Case> {
  const { listing } = await createActiveListing(prisma, seller.id);
  const { payment } = await bought(buyer.token, [listing.id]);
  return { owner: buyer, params: { paymentId: payment.id }, alsoNot: [seller, admin] };
}

/** For administrators only: the person it is about may not either. */
const forAdmin = (params: Record<string, string>, body?: unknown): Case => ({
  owner: admin,
  params,
  alsoNot: [seller, buyer],
  ...(body === undefined ? {} : { body }),
});
const inReview = async () => (await createInReview(prisma, seller.id)).check.id;
async function reportId(): Promise<string> {
  const { asker, messageId } = await chat();
  const res = await callApi(`${API_BASE_PATH}/messages/${messageId}/report`, {
    method: 'POST',
    headers: {
      'cf-connecting-ip': randomIp(),
      'content-type': 'application/json',
      authorization: `Bearer ${asker.token}`,
    },
    body: JSON.stringify({ reason: 'spam' }),
  });
  expect(res.ok).toBe(true);
  return (await system((tx) => tx.messageReport.findFirstOrThrow({ where: { messageId } }))).id;
}
/** Each time of another person: one may have only one request open. */
async function payoutId(): Promise<string> {
  const person = await signedIn(prisma);
  await earn(prisma, person.id, { available: 5_000 });
  const res = await askForPayout(person, { amountCzk: 1_000, bankAccount: BANK_ACCOUNT });
  return z.object({ id: z.uuid() }).parse(await res.json()).id;
}
const model = async () => (await createProduct(prisma)).id;

const CASES: Record<string, Record<string, Prepare>> = {
  getProduct: {
    'an archived model': async () => ({
      owner: admin,
      params: { productId: (await createProduct(prisma, { isArchived: true })).id },
      isOpen: true,
    }),
  },
  getListing: {
    'a draft': async () => ({ ...ofSeller(await draft()), alsoNot: [buyer], isOpen: true }),
    'one being checked': async () => ({
      ...ofSeller(await listingThat('checking')),
      alsoNot: [buyer],
      isOpen: true,
    }),
  },
  updateListing: { 'a draft': async () => ofSeller(await draft(), { body: { priceCzk: 999 } }) },
  deleteListing: { 'a draft': async () => ofSeller(await draft()) },
  uploadListingPhoto: { 'of a draft': async () => ofAngle(await draft(), { files: ['full', 'thumb'] }) },
  deleteListingPhoto: { 'of a draft': async () => ofAngle(await completeDraft()) },
  submitListing: { 'a complete draft': async () => ofSeller(await completeDraft()) },
  unsubmitListing: {
    'one being checked': async () => {
      const listingId = await completeDraft();
      const res = await callApi(`${API_BASE_PATH}/listings/${listingId}/submit`, {
        method: 'POST',
        headers: { 'cf-connecting-ip': randomIp(), authorization: `Bearer ${seller.token}` },
      });
      expect(res.ok).toBe(true);
      return ofSeller(listingId);
    },
  },
  withdrawListing: {
    'one on sale': async () => ofSeller((await createActiveListing(prisma, seller.id)).listing.id),
  },
  reopenListing: { 'a withdrawn one': async () => ofSeller(await listingThat('withdrawn')) },
  listListingAiChecks: {
    'one being checked': async () => ({ ...ofSeller(await listingThat('checking')), alsoNot: [buyer] }),
  },
  getMedia: {
    'a photo of a draft': async () => ({
      owner: seller,
      params: { key: await photoOfDraft() },
      alsoNot: [buyer],
      isOpen: true,
    }),
    'a photo in a conversation': async () => {
      const { id, asker, owner } = await chat();
      const imageKey = await imageKeyOf(id, owner.token);
      await send(id, owner.token, { imageKey });
      return { owner: asker, params: { key: imageKey }, alsoNot: [admin], isOpen: true };
    },
  },

  getConversation: { 'of two others': () => inChat() },
  listMessages: { 'of two others': () => inChat() },
  sendMessage: {
    'of two others': () => inChat(() => ({ body: { clientMessageId: crypto.randomUUID(), body: 'Ahoj' } })),
  },
  uploadChatImage: { 'of two others': () => inChat(() => ({ files: ['full'] })) },
  markConversationRead: {
    'of two others': () => inChat((lastMessageId) => ({ body: { lastMessageId } })),
  },
  reportMessage: {
    'of two others': async () => {
      const { asker, messageId } = await chat();
      return { owner: asker, params: { messageId }, body: { reason: 'spam' }, alsoNot: [admin] };
    },
  },

  getPayment: { 'of another buyer': unpaidPayment },
  cancelPayment: { 'of another buyer': unpaidPayment },
  getOrder: {
    'of two others': async () => ({ owner: buyer, params: { orderId: await paidOrder() }, alsoNot: [admin] }),
  },
  shipOrder: {
    'of two others': async () => ({
      owner: seller,
      params: { orderId: await paidOrder() },
      alsoNot: [buyer, admin],
    }),
  },
  confirmDelivery: {
    'of two others': async () => ({
      owner: buyer,
      params: { orderId: await shippedOrder() },
      alsoNot: [seller, admin],
    }),
  },

  adminGetAiReview: { 'a check': async () => forAdmin({ aiCheckId: await inReview() }) },
  adminDecideAiReview: {
    'a check': async () => forAdmin({ aiCheckId: await inReview() }, { decision: 'approve' }),
  },
  adminGetReport: { 'a report': async () => forAdmin({ reportId: await reportId() }) },
  adminResolveReport: {
    'a report': async () => forAdmin({ reportId: await reportId() }, { action: 'hide_message' }),
  },
  adminGetUser: { 'a person': () => Promise.resolve(forAdmin({ userId: buyer.id })) },
  adminSetUserRole: {
    'a person': async () => forAdmin({ userId: (await signedIn(prisma)).id }, { role: 'admin' }),
    themselves: () =>
      Promise.resolve({ ...forAdmin({ userId: stranger.id }, { role: 'customer' }), alsoNot: [seller] }),
  },
  adminUpdateProduct: { 'a model': async () => forAdmin({ productId: await model() }, { model: 'Jiný' }) },
  adminUploadProductImage: {
    'a model': async () => ({ ...forAdmin({ productId: await model() }), files: ['full'] }),
  },
  adminGetOrder: { 'an order': async () => forAdmin({ orderId: await paidOrder() }) },
  adminSetOrderStatus: {
    'an order': async () =>
      forAdmin({ orderId: await shippedOrder() }, { status: 'delivered', note: 'Test' }),
  },
  adminCancelOrder: {
    'an order': async () => forAdmin({ orderId: await paidOrder() }, { reason: 'Test', relistListing: true }),
  },
  adminGetPayout: { 'a payout': async () => forAdmin({ payoutId: await payoutId() }) },
  adminRevealPayoutBankDetails: { 'a payout': async () => forAdmin({ payoutId: await payoutId() }) },
  adminDecidePayout: {
    'a payout': async () => forAdmin({ payoutId: await payoutId() }, { action: 'mark_paid' }),
  },
};

const withResource = specOperations().filter(
  ({ path, ...operation }) => path.includes('{') && operation['x-not-implemented-yet'] === undefined,
);

function request(
  { method, path }: { method: string; path: string },
  { params, body, files }: Case,
  token: string | undefined,
): Promise<Response> {
  const target = path.replaceAll(/\{(\w+)\}/g, (_all, name: string) => {
    const value = params[name];
    if (value === undefined) throw new Error(`no ${name} for ${path}`);
    return encodeURIComponent(value);
  });
  const headers = new Headers({ 'cf-connecting-ip': randomIp(), 'idempotency-key': crypto.randomUUID() });
  if (token !== undefined) headers.set('authorization', `Bearer ${token}`);
  let content: BodyInit | undefined;
  if (files) {
    const form = new FormData();
    const bytes = { full: testJpeg(), thumb: testJpeg({ width: 480, height: 360 }) };
    for (const name of files)
      form.append(name, new File([bytes[name]], `${name}.jpg`, { type: 'image/jpeg' }));
    content = form;
  } else if (body !== undefined) {
    headers.set('content-type', 'application/json');
    content = JSON.stringify(body);
  }
  return callApi(`${API_BASE_PATH}${target}`, {
    method: method.toUpperCase(),
    headers,
    ...(content === undefined ? {} : { body: content }),
  });
}

const Found = z.array(z.object({ table: z.string(), rows: z.string() }));

/**
 * Every row of the database that points to one of the ids, by any column of
 * any table, and every object of the bucket: whatever a request does to
 * somebody's things shows here, also in a table that does not exist yet.
 */
async function everythingAbout(ids: readonly string[]): Promise<string[]> {
  const wanted = `{${ids.join(',')}}`;
  const found = await system(
    (tx) => tx.$queryRaw`
      select c.table_name as "table", query_to_xml(
          format('select t::text as r from public.%I t where %s order by 1', c.table_name,
                 string_agg(format('%I = any(%L::uuid[])', c.column_name, ${wanted}::text), ' or ')),
          false, true, '')::text as rows
      from information_schema.columns c
      join information_schema.role_table_grants g using (table_schema, table_name)
      where c.table_schema = 'public' and c.data_type = 'uuid'
        and g.grantee = current_user and g.privilege_type = 'SELECT'
      group by c.table_name order by c.table_name`,
  );
  const rows = Found.parse(found).filter((one) => one.rows.includes('<r>'));
  const { objects } = await env.MEDIA.list();
  return [
    ...rows.map((one) => `${one.table} ${one.rows}`),
    ...objects.map(({ key, etag }) => `${key} ${etag}`),
  ];
}

const answerOf = async (res: Response) => `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;

describe('a resource of somebody else', () => {
  it('is tried with every operation that has one in its path', () => {
    expect(withResource.map(({ operationId }) => operationId).sort()).toEqual(Object.keys(CASES).sort());
  });

  const cases = withResource.flatMap((operation) =>
    Object.entries(CASES[operation.operationId] ?? {}).map(
      ([name, prepare]) => [operation.operationId, name, operation, prepare] as const,
    ),
  );
  it.each(cases)('%s: %s', async (_operationId, _name, operation, prepare) => {
    const prepared = await prepare();
    const ids = Object.values(prepared.params).flatMap((value) => value.match(/[0-9a-f-]{36}/g) ?? []);
    const before = await everythingAbout(ids);
    expect(before.length).toBeGreaterThan(0);

    const refusal = operation.path.startsWith('/admin/') ? '403 forbidden' : '404 not_found';
    for (const { token } of [stranger, ...(prepared.alsoNot ?? [])]) {
      expect(await answerOf(await request(operation, prepared, token))).toBe(refusal);
    }
    expect(await answerOf(await request(operation, prepared, undefined))).toBe(
      prepared.isOpen ? '404 not_found' : '401 unauthenticated',
    );
    expect(await everythingAbout(ids)).toEqual(before);

    const res = await request(operation, prepared, prepared.owner.token);
    expect(res.ok, `the owner got ${res.status}`).toBe(true);
    await res.body?.cancel();
  });
});
