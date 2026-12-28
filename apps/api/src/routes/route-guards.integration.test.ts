import { ApiErrorBody } from '@solecheck/contracts';
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ERROR_SCHEMA, specOperations, validateAgainst, type SpecOperation } from '../../test/openapi.ts';
import { app, MAX_JSON_BODY_BYTES, MAX_WEBHOOK_BODY_BYTES } from '../app.ts';
import { API_BASE_PATH } from '../server/http/paths.ts';
import {
  CATALOG_CACHE_CONTROL,
  DEFAULT_CACHE_CONTROL,
  SECURITY_HEADERS,
} from '../server/security/headers.ts';
import type { LimiterName } from '../server/security/rate-limit.ts';
import { BASE_URL } from '../test/api.ts';
import { randomIp } from '../test/auth.ts';
import { testPrisma } from '../test/db.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { ticketFor } from '../test/sockets.ts';

/**
 * plan.md M8.1 (architecture.md §§ 13.3, 13.4): what holds for every route. The
 * operations come from docs/api.yaml, which the contract test keeps equal to
 * the routes, so a new one without a limit fails here.
 */
const prisma = testPrisma();
let admin: Person;
beforeAll(async () => {
  admin = await signedIn(prisma, { role: 'admin' });
});
afterAll(() => prisma.$disconnect());

type By = 'user' | 'ip';
type Limit = { name: LimiterName; by: By };
const auth: Limit = { name: 'RL_AUTH', by: 'ip' };
const api: Limit = { name: 'RL_API', by: 'user' };
const apiByIp: Limit = { name: 'RL_API', by: 'ip' };
const upload: Limit = { name: 'RL_UPLOAD', by: 'user' };

/** The strictest limit of each operation, § 13.3. */
const LIMITS: Record<string, Limit | 'none'> = {
  // Neither touches the database before it knows who is calling: see the routes.
  health: 'none',
  stripeWebhook: 'none',

  register: auth,
  login: auth,
  requestEmailVerification: auth,
  confirmEmailVerification: auth,
  forgotPassword: auth,
  resetPassword: auth,
  changePassword: auth,
  googleStart: auth,
  exchangeCode: auth,

  uploadListingPhoto: upload,
  uploadChatImage: upload,
  adminUploadProductImage: upload,
  sendMessage: { name: 'RL_MSG', by: 'user' },
  submitListing: { name: 'RL_AI_SUBMIT', by: 'user' },
  createCheckout: { name: 'RL_CHECKOUT', by: 'user' },

  // Nobody is signed in there, or it does not matter who.
  getPublicConfig: apiByIp,
  googleComplete: apiByIp,
  getFacets: apiByIp,

  logout: api,
  getMe: api,
  updateMe: api,
  deleteMe: api,
  getBadges: api,
  listMyListings: api,
  registerPushToken: api,
  listProducts: api,
  getProduct: api,
  searchListings: api,
  createListing: api,
  getListing: api,
  updateListing: api,
  deleteListing: api,
  deleteListingPhoto: api,
  unsubmitListing: api,
  withdrawListing: api,
  reopenListing: api,
  listListingAiChecks: api,
  getMedia: api,
  listConversations: api,
  openConversation: api,
  getConversation: api,
  listMessages: api,
  markConversationRead: api,
  reportMessage: api,
  createRealtimeTicket: api,
  // Of the user in the ticket, not in a token.
  connectRealtime: api,
  quoteCheckout: api,
  getPayment: api,
  cancelPayment: api,
  listOrders: api,
  getOrder: api,
  shipOrder: api,
  confirmDelivery: api,
  getWallet: api,
  listWalletTransactions: api,
  getPayoutDetails: api,
  setPayoutDetails: api,
  listMyPayouts: api,
  requestPayout: api,
  adminListAiReviews: api,
  adminGetAiReview: api,
  adminDecideAiReview: api,
  adminListReports: api,
  adminGetReport: api,
  adminResolveReport: api,
  adminListUsers: api,
  adminGetUser: api,
  adminSetUserRole: api,
  adminCreateProduct: api,
  adminListBrands: api,
  adminUpdateProduct: api,
  adminListOrders: api,
  adminGetOrder: api,
  adminSetOrderStatus: api,
  adminCancelOrder: api,
  adminListPayouts: api,
  adminGetPayout: api,
  adminRevealPayoutBankDetails: api,
  adminDecidePayout: api,
};
const operations = specOperations();
const named = operations.map((operation) => [operation.operationId, operation] as const);

type Sent = {
  token?: string;
  ip?: string;
  bindings?: Partial<Record<keyof Env, unknown>>;
  init?: RequestInit;
};

/** The Worker with some of its bindings replaced. Ids in the path are of nothing that exists. */
async function call(method: string, path: string, { token, ip, bindings, init }: Sent = {}) {
  const ctx = createExecutionContext();
  const target = path.replaceAll(/\{\w+\}/g, () => crypto.randomUUID());
  const headers = new Headers(init?.headers);
  headers.set('cf-connecting-ip', ip ?? randomIp());
  headers.set('origin', 'https://evil.example');
  if (token !== undefined) headers.set('authorization', `Bearer ${token}`);
  const request = new Request(`${BASE_URL}${target}`, { ...init, method: method.toUpperCase(), headers });
  const res = await app.fetch(request, { ...env, ...bindings }, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
/** Who is calling as the operation wants to know it. */
async function asAdmin(operation: SpecOperation): Promise<{ operation: SpecOperation; sent: Sent }> {
  if (operation.operationId !== 'connectRealtime') return { operation, sent: { token: admin.token } };
  const ticket = encodeURIComponent(await ticketFor(admin.token));
  return {
    operation: { ...operation, path: `${operation.path}?ticket=${ticket}` },
    sent: { init: { headers: { upgrade: 'websocket' } } },
  };
}
const callOperation = ({ method, path }: SpecOperation, sent?: Sent) =>
  call(method, `${API_BASE_PATH}${path}`, sent);

const LIMITERS: readonly LimiterName[] = [
  'RL_AUTH',
  'RL_API',
  'RL_UPLOAD',
  'RL_MSG',
  'RL_AI_SUBMIT',
  'RL_CHECKOUT',
];

/** Limiters of which only `spent` have nothing left; `keys` is what they were asked about. */
function limiters(spent: readonly LimiterName[]) {
  const keys: string[] = [];
  const limiter = (name: LimiterName) => ({
    limit: ({ key }: { key: string }) => {
      keys.push(key);
      return Promise.resolve({ success: !spent.includes(name) });
    },
  });
  return { keys, bindings: Object.fromEntries(LIMITERS.map((name) => [name, limiter(name)])) };
}

function expectGuarded(res: Response) {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) expect(res.headers.get(name)).toBe(value);
  expect([...res.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([]);
}

async function expectRateLimited(res: Response) {
  expect(res.status).toBe(429);
  expect(res.headers.get('retry-after')).toBe('60');
  expect(res.headers.get('cache-control')).toBe(DEFAULT_CACHE_CONTROL);
  expectGuarded(res);
  const body: unknown = await res.json();
  expect(validateAgainst(ERROR_SCHEMA, body)).toEqual([]);
  expect(ApiErrorBody.parse(body).error.code).toBe('rate_limited');
}

describe('rate limits', () => {
  it('are decided for every operation', () => {
    expect(Object.keys(LIMITS).sort()).toEqual(operations.map(({ operationId }) => operationId).sort());
  });

  it.each(named)('%s', async (operationId, operation) => {
    const limit = LIMITS[operationId];
    const ip = randomIp();
    if (limit === undefined || limit === 'none') {
      const { keys, bindings } = limiters(LIMITERS);
      expect((await callOperation(operation, { ip, bindings })).status).not.toBe(429);
      expect(keys).toEqual([]);
      return;
    }
    const { keys, bindings } = limiters([limit.name]);
    const { operation: known, sent } = await asAdmin(operation);
    await expectRateLimited(await callOperation(known, { ip, bindings, ...sent }));
    const who = limit.by === 'ip' ? ip : admin.id;
    expect(keys.at(-1)).toMatch(new RegExp(`^${limit.name}:(media:)?${who.replaceAll('.', '\\.')}$`));
  });

  it('take a whole /64 of IPv6 for one caller', async () => {
    const [operation] = operations.filter(({ operationId }) => operationId === 'login');
    if (!operation) throw new Error('login is not in api.yaml');
    const { keys, bindings } = limiters(['RL_AUTH']);
    for (const ip of ['2001:db8:1:2::1', '2001:DB8:1:2:ffff::9', '2001:db8:1:3::1', '::ffff:192.0.2.7']) {
      await expectRateLimited(await callOperation(operation, { ip, bindings }));
    }
    expect(keys).toEqual([
      'RL_AUTH:2001:db8:1:2::/64',
      'RL_AUTH:2001:db8:1:2::/64',
      'RL_AUTH:2001:db8:1:3::/64',
      'RL_AUTH:192.0.2.7',
    ]);
  });

  it('hold for the callback of Google as well, which is not in api.yaml', async () => {
    const { bindings } = limiters(['RL_API']);
    await expectRateLimited(await call('get', '/api/auth/callback/google', { bindings }));
  });

  it('count guests of the catalogue by their address', async () => {
    const ip = randomIp();
    for (const operationId of ['searchListings', 'getListing', 'listProducts', 'getMedia', 'quoteCheckout']) {
      const operation = operations.find((one) => one.operationId === operationId);
      if (!operation) throw new Error(`${operationId} is not in api.yaml`);
      const { keys, bindings } = limiters(['RL_API']);
      await expectRateLimited(await callOperation(operation, { ip, bindings }));
      expect(keys).toEqual([`RL_API:${operationId === 'getMedia' ? 'media:' : ''}${ip}`]);
    }
  });
});

describe('an operation for signed-in users', () => {
  const Security = z.array(z.record(z.string(), z.unknown())).optional();
  const signedInOnly = named.filter(([, { security }]) => Security.parse(security) === undefined);

  it.each(signedInOnly)('%s refuses others without asking the database', async (_id, operation) => {
    // Nothing listens there: whoever asked would answer 500.
    const bindings = { HYPERDRIVE: { connectionString: 'postgresql://nobody:x@127.0.0.1:1/none' } };
    for (const token of [undefined, 'made-up', `${crypto.randomUUID()}.${'A'.repeat(43)}=`]) {
      const res = await callOperation(operation, { bindings, ...(token === undefined ? {} : { token }) });
      expect(res.status).toBe(401);
      expect(ApiErrorBody.parse(await res.json()).error.code).toBe('unauthenticated');
    }
  });
});

/** May be kept by the app, though not without asking (§ 13.4). */
const CATALOGUE = ['searchListings', 'listProducts', 'getFacets'];

describe('headers', () => {
  it.each(named)('%s', async (operationId, operation) => {
    const guest = await callOperation(operation);
    expectGuarded(guest);
    const isCatalogue = guest.ok && CATALOGUE.includes(operationId);
    expect(guest.headers.get('cache-control')).toBe(
      isCatalogue ? CATALOG_CACHE_CONTROL : DEFAULT_CACHE_CONTROL,
    );
    if (operation.method !== 'get') return;
    const own = await callOperation(operation, { token: admin.token });
    expectGuarded(own);
    expect(own.headers.get('cache-control')).toBe(
      own.ok && CATALOGUE.includes(operationId) ? CATALOG_CACHE_CONTROL : DEFAULT_CACHE_CONTROL,
    );
  });

  it('let no error of the catalogue be kept', async () => {
    const down = { HYPERDRIVE: { connectionString: 'postgresql://nobody:x@127.0.0.1:1/none' } };
    for (const path of ['/listings', '/products', `/products/${crypto.randomUUID()}`]) {
      for (const [bindings, status] of [
        [down, 500],
        [{}, path.includes('products/') ? 404 : 200],
      ] as const) {
        const res = await call('get', `${API_BASE_PATH}${path}`, { bindings });
        expect(res.status, path).toBe(status);
        if (!res.ok) expect(res.headers.get('cache-control')).toBe(DEFAULT_CACHE_CONTROL);
      }
    }
  });
});

describe('an unknown route or method', () => {
  it.each([
    ['get', '/api/v1/no-such-route'],
    ['get', '/api/v2/config'],
    ['get', '/api/auth/get-session'],
    ['get', '/'],
    ['delete', '/api/v1/config'],
    ['patch', '/api/v1/me/badges'],
    ['put', '/api/v1/webhooks/stripe'],
    // A preflight of a browser: no route, and no permission.
    ['options', '/api/v1/listings'],
    ['options', '/api/v1/me'],
  ])('%s %s is the same 404', async (method, path) => {
    const res = await call(method, path, {
      token: admin.token,
      init: { headers: { 'access-control-request-method': 'POST' } },
    });
    expect(res.status).toBe(404);
    expectGuarded(res);
    expect(res.headers.get('cache-control')).toBe(DEFAULT_CACHE_CONTROL);
    expect(ApiErrorBody.parse(await res.json()).error.code).toBe('not_found');
  });
});

describe('the size of a request', () => {
  const Body = z.object({ content: z.record(z.string(), z.unknown()) }).optional();
  const isUpload = ({ requestBody }: SpecOperation) =>
    Object.keys(Body.parse(requestBody)?.content ?? {}).includes('multipart/form-data');
  const writes = named.filter(([, { method }]) => method !== 'get');

  it.each(writes)('%s', async (operationId, operation) => {
    const most = operationId === 'stripeWebhook' ? MAX_WEBHOOK_BODY_BYTES : MAX_JSON_BODY_BYTES;
    const body = 'x'.repeat(most + 1);
    // Also without a Content-Length to go by.
    const stream = new Blob([body]).stream();
    for (const init of [{ body }, { body: stream }]) {
      const res = await callOperation(operation, { init });
      // Photos have a limit of their own, and nobody reads one of a guest.
      expect(res.status).toBe(isUpload(operation) ? 401 : 413);
      expectGuarded(res);
      expect(res.headers.get('cache-control')).toBe(DEFAULT_CACHE_CONTROL);
    }
  });
});
