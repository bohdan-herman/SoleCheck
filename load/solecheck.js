/* global __ENV, open */
/**
 * k6 load test of the API (architecture.md § 13.2, plan.md M8.4). How to run
 * it, and what has to be prepared: load/README.md. It goes only to
 * `solecheck-preview` or a local Worker, and takes the accounts from a file
 * that is not in the repository.
 */
import { check, fail, sleep } from 'k6';
import { SharedArray } from 'k6/data';
import crypto from 'k6/crypto';
import exec from 'k6/execution';
import http from 'k6/http';
import { Rate, Trend } from 'k6/metrics';
import ws from 'k6/ws';
import { allowedSocket, allowedTarget, assertTestEnvironment } from './target.js';

const BASE = allowedTarget(__ENV.BASE_URL);
const API = `${BASE}/api/v1`;
const PROFILE = __ENV.PROFILE || 'smoke';
const SOCKETS = Number(__ENV.SOCKETS || 500);
const WITH_AI = __ENV.AI === '1';

/** `[{ "email": "…", "password": "…" }]`, accounts made only for this. */
const accounts = new SharedArray('accounts', () => JSON.parse(open(__ENV.USERS_FILE || './users.json')));
if (WITH_AI && !(__ENV.PHOTO_FULL && __ENV.PHOTO_THUMB))
  throw new Error('AI=1 needs PHOTO_FULL and PHOTO_THUMB');
/** The two variants of one JPEG as the app sends them; the same for all six angles. */
const photos = WITH_AI ? { full: open(__ENV.PHOTO_FULL, 'b'), thumb: open(__ENV.PHOTO_THUMB, 'b') } : null;

// --- Profiles ---------------------------------------------------------------

/** Iterations per second, for how long, and whether the devices are connected as well. */
const PROFILES = {
  /** Does the script itself work? Not a measurement. */
  smoke: { rps: 2, duration: '30s', sockets: Math.min(SOCKETS, 10) },
  /** 50 RPS for 10 minutes with 500 WebSockets. */
  steady: { rps: 50, duration: '10m', sockets: SOCKETS },
  /** 150 RPS for a minute. */
  burst: { rps: 150, duration: '1m', sockets: 0 },
  /** Only the WebSockets, e.g. SOCKETS=2000, with a few messages to measure. */
  sockets: { rps: 0, duration: '5m', sockets: SOCKETS },
};
const profile = PROFILES[PROFILE];
if (!profile) throw new Error(`PROFILE must be one of ${Object.keys(PROFILES).join(', ')}`);

/** § 13.2: what people do, in parts of all requests. */
const MIX = { catalogue: 0.7, chat: 0.15, mine: 0.1, checkout: 0.05 };
/** What PROFILE=sockets sends, to have something to measure. */
const MESSAGES_ONLY_PER_MINUTE = 300;
/** RL_API lets 300 WebSockets a minute in from one address (§ 13.3); this stays below. */
const SOCKETS_PER_MINUTE = 200;
const rampSeconds = Math.ceil((profile.sockets / SOCKETS_PER_MINUTE) * 60);

function seconds(duration) {
  return duration.endsWith('m') ? parseInt(duration, 10) * 60 : parseInt(duration, 10);
}

function scenarios() {
  const all = {};
  const { rps, duration, sockets } = profile;
  for (const [name, share] of Object.entries(MIX)) {
    if (rps === 0) continue;
    all[name] = {
      executor: 'constant-arrival-rate',
      exec: name,
      // By the minute, so that small shares are whole numbers.
      rate: Math.max(1, Math.round(rps * 60 * share)),
      timeUnit: '1m',
      duration,
      // The devices connect first.
      startTime: `${rampSeconds}s`,
      preAllocatedVUs: Math.max(2, Math.ceil(rps * share * 2)),
      maxVUs: Math.max(5, Math.ceil(rps * share * 10)),
    };
  }
  if (sockets > 0) {
    all.devices = {
      executor: 'per-vu-iterations',
      exec: 'device',
      vus: sockets,
      iterations: 1,
      maxDuration: `${rampSeconds + seconds(duration) + 60}s`,
    };
  }
  if (PROFILE === 'sockets') {
    all.chat = {
      executor: 'constant-arrival-rate',
      exec: 'chat',
      rate: MESSAGES_ONLY_PER_MINUTE,
      timeUnit: '1m',
      duration,
      startTime: `${rampSeconds}s`,
      preAllocatedVUs: 10,
      maxVUs: 50,
    };
  }
  if (WITH_AI) {
    // 20 checks in 10 minutes and no more: each one costs money.
    all.ai = {
      executor: 'constant-arrival-rate',
      exec: 'aiCheck',
      rate: 2,
      timeUnit: '1m',
      duration: '10m',
      startTime: `${rampSeconds}s`,
      preAllocatedVUs: 4,
      maxVUs: 10,
    };
  }
  return all;
}

// --- What is measured --------------------------------------------------------

const serverErrors = new Rate('server_errors');
const rateLimited = new Rate('rate_limited');
const delivery = new Trend('ws_delivery', true);
const aiDuration = new Trend('ai_check', true);
const socketsOpened = new Rate('ws_opened');

/** Names of the requests with a target. Plain words: a threshold is `metric{name:value}`. */
const LIST = 'listings_search';
const DETAIL = 'listing_detail';
const MESSAGE = 'message_send';
const CHECKOUT = 'checkout_create';
const PHOTO = 'photo_upload';

/** The targets of § 13.2 that can be seen from outside; the others are in load/README.md. */
function thresholds() {
  const goals = {
    server_errors: [PROFILE === 'burst' ? 'rate<0.01' : 'rate<0.005'],
    // More than this and the accounts are too few: the test measures its own limits.
    rate_limited: ['rate<0.001'],
  };
  // Too few requests to say anything about their times.
  if (PROFILE === 'smoke') return goals;
  if (profile.rps > 0) {
    goals[`http_req_duration{name:${LIST}}`] = ['p(95)<=300', 'p(99)<=600'];
    goals[`http_req_duration{name:${DETAIL}}`] = ['p(95)<=200', 'p(99)<=400'];
    goals[`http_req_duration{name:${CHECKOUT}}`] = ['p(95)<=1200', 'p(99)<=2500'];
  }
  goals[`http_req_duration{name:${MESSAGE}}`] = ['p(95)<=300', 'p(99)<=600'];
  if (profile.sockets > 0) {
    goals.ws_opened = ['rate>0.99'];
    goals.ws_delivery = ['p(95)<=1000'];
  }
  if (WITH_AI) {
    goals.ai_check = ['p(95)<=60000', 'p(99)<=180000'];
    goals[`http_req_duration{name:${PHOTO}}`] = ['p(95)<=1500'];
  }
  return goals;
}

export const options = {
  scenarios: scenarios(),
  thresholds: thresholds(),
  summaryTrendStats: ['count', 'avg', 'med', 'p(95)', 'p(99)', 'max'],
  // An answer that sends us elsewhere is not followed: the address was checked, the next one would not be.
  maxRedirects: 0,
  // Signing in is slow on purpose, see `setup`.
  setupTimeout: '30m',
  userAgent: 'solecheck-load-test',
  // Without `url`: the one of a WebSocket has the ticket in it.
  systemTags: ['status', 'method', 'name', 'scenario', 'check', 'error_code', 'expected_response'],
};

// --- Requests ---------------------------------------------------------------

/** One request; `expected` are the statuses that are no failure of the server. */
function request(method, path, name, { token, body, headers, expected = [200, 201, 204] } = {}) {
  const isForm = body !== undefined && typeof body === 'object' && body.isForm === true;
  const res = http.request(
    method,
    `${API}${path}`,
    body === undefined ? null : isForm ? body.parts : JSON.stringify(body),
    {
      tags: { name },
      headers: {
        ...(body === undefined || isForm ? {} : { 'Content-Type': 'application/json' }),
        ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
        ...headers,
      },
      responseCallback: http.expectedStatuses(...expected),
    },
  );
  // 0 is no answer at all.
  serverErrors.add(res.status === 0 || res.status >= 500);
  rateLimited.add(res.status === 429);
  check(res, { [`${name} is expected`]: ({ status }) => expected.includes(status) });
  return res;
}

function uuid() {
  const hex = crypto.hexEncode(crypto.randomBytes(16));
  const variant = '89ab'[parseInt(hex[16], 16) % 4];
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20)}`;
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** In turn, so that every account has the same share of its limits. */
const nextUser = (users) => users[exec.scenario.iterationInTest % users.length];

// --- Setup ------------------------------------------------------------------

/** RL_AUTH: 10 sign-ins a minute from one address. */
const PAUSE_BETWEEN_LOGINS = 6.5;
/** The limits of § 13.3 per person and minute, with half as much again to spare. */
const SPARE = 1.5;

function accountsNeeded() {
  const perMinute = profile.rps * 60;
  return Math.ceil(
    Math.max(
      2,
      ((perMinute * MIX.checkout) / 10) * SPARE,
      ((PROFILE === 'sockets' ? MESSAGES_ONLY_PER_MINUTE : perMinute * MIX.chat * SEND_SHARE) / 30) * SPARE,
      (perMinute / 300) * SPARE,
      // UserHub keeps 20 devices of one person.
      profile.sockets / 15,
    ),
  );
}

function signIn({ email, password }) {
  const session = request('POST', '/auth/login', 'POST /auth/login', { body: { email, password } });
  // Neither the address nor the answer: both would end up in the output.
  if (session.status !== 200) fail(`an account of USERS_FILE cannot sign in (${session.status})`);
  const token = session.json('token');
  const mine = request('GET', '/me/listings?status=active&limit=50', 'GET /me/listings', { token });
  if (session.json('user.emailVerified') !== true) fail('an account of USERS_FILE has no confirmed e-mail');
  if (session.json('user.role') !== 'customer') fail('the accounts of USERS_FILE must be ordinary users');
  return {
    id: session.json('user.id'),
    token,
    listingIds: mine.json('items').map(({ id }) => id),
  };
}

export function setup() {
  const health = request('GET', '/health', 'GET /health');
  const config = request('GET', '/config', 'GET /config');
  assertTestEnvironment(health.json(), config.json());

  const needed = accountsNeeded();
  if (accounts.length < needed) fail(`PROFILE=${PROFILE} needs ${needed} accounts, not ${accounts.length}`);
  const users = accounts.slice(0, needed).map((account, index) => {
    if (index > 0) sleep(PAUSE_BETWEEN_LOGINS);
    return signIn(account);
  });
  const withoutListing = users.filter(({ listingIds }) => listingIds.length === 0).length;
  if (withoutListing > 0) fail(`${withoutListing} accounts have no active listing, see load/README.md`);

  // Everybody writes to the next one, so that both sides of every conversation are ours.
  const conversations = users.map((user, index) => {
    const seller = users[(index + 1) % users.length];
    const opened = request('POST', '/conversations', 'POST /conversations', {
      token: user.token,
      body: { listingId: seller.listingIds[0] },
    });
    if (opened.status !== 200 && opened.status !== 201) fail(`no conversation (${opened.status})`);
    return { id: opened.json('id'), token: user.token };
  });
  return { users, conversations };
}

// --- 70 %: the catalogue -----------------------------------------------------

const FILTERS = [
  '',
  'sort=price_asc',
  'condition=used&priceMin=1000&priceMax=8000',
  'sizeEu=42&sizeEu=43',
  'category=lifestyle&minAiScore=7',
  'q=dunk',
];

export function catalogue({ users }) {
  // Signed in: guests all count as one address, and the limit of one is 300 a minute.
  const { token } = nextUser(users);
  if (exec.scenario.iterationInTest % 7 < 3) {
    const { listingIds } = pick(users);
    request('GET', `/listings/${pick(listingIds)}`, DETAIL, { token });
    return;
  }
  request('GET', `/listings?${pick(FILTERS)}`, LIST, { token });
}

// --- 15 %: the chat ----------------------------------------------------------

/** The rest is reading: the list, and the messages of one conversation. */
const SEND_SHARE = 0.4;
/** The recipient's socket finds out from it how long the message has travelled. */
const SENT_AT = 'load-test ';

export function chat({ conversations }) {
  const turn = exec.scenario.iterationInTest;
  const { id, token } = conversations[turn % conversations.length];
  if (PROFILE === 'sockets' || Math.random() < SEND_SHARE) {
    request('POST', `/conversations/${id}/messages`, MESSAGE, {
      token,
      body: { clientMessageId: uuid(), body: `${SENT_AT}${Date.now()}` },
    });
  } else if (turn % 2 === 0) {
    request('GET', '/conversations', 'GET /conversations', { token });
  } else {
    request('GET', `/conversations/${id}/messages`, 'GET /conversations/{id}/messages', { token });
  }
}

/** One connected device: opens a socket, says ping as the app does, and measures what arrives. */
export function device({ users }) {
  // Every device is one iteration. The number of a VU would not do: those count through all scenarios.
  const index = exec.scenario.iterationInTest;
  // One after another: they all come from one address.
  sleep((index / profile.sockets) * rampSeconds);
  const user = users[index % users.length];
  const issued = request('POST', '/realtime/ticket', 'POST /realtime/ticket', {
    token: user.token,
    body: { deviceId: uuid() },
  });
  if (issued.status !== 200) {
    socketsOpened.add(false);
    return;
  }
  const url = allowedSocket(BASE, issued.json('url'));
  const openFor = (rampSeconds + seconds(profile.duration)) * 1000 - (Date.now() - exec.scenario.startTime);
  const res = ws.connect(
    `${url}?ticket=${encodeURIComponent(issued.json('ticket'))}`,
    { tags: { name: 'realtime' } },
    (socket) => {
      socket.on('message', (frame) => {
        const { type, data } = JSON.parse(frame);
        if (type !== 'message.created' || data.senderId === user.id) return;
        if (data.body !== null && data.body.startsWith(SENT_AT)) {
          delivery.add(Date.now() - Number(data.body.slice(SENT_AT.length)));
        }
      });
      socket.setInterval(() => socket.send('{"type":"ping","data":{}}'), 30_000);
      socket.setTimeout(() => socket.close(), Math.max(1_000, openFor));
    },
  );
  socketsOpened.add(res !== null && res.status === 101);
}

// --- 10 %: one's own things -----------------------------------------------------

const MINE = ['/me', '/me/badges', '/me/listings', '/orders?role=buyer', '/orders?role=seller', '/wallet'];

export function mine({ users }) {
  const path = pick(MINE);
  request('GET', path, `GET ${path.split('?')[0]}`, { token: nextUser(users).token });
}

// --- 5 %: checkout, never paid ---------------------------------------------------

export function checkout({ users }) {
  const buyer = nextUser(users);
  const seller = pick(users.filter(({ id }) => id !== buyer.id));
  const created = request('POST', '/checkout', CHECKOUT, {
    token: buyer.token,
    headers: { 'Idempotency-Key': uuid() },
    body: {
      listingIds: [pick(seller.listingIds)],
      shipping: { method: 'zasilkovna', pointId: null, pointLabel: 'Z-BOX Test 1, Praha' },
      recipient: { name: 'Load Test', phone: '+420777123456', email: 'load-test@example.test' },
    },
    // Somebody else has the pair reserved right now.
    expected: [201, 409],
  });
  if (created.status !== 201) return;
  // Gives the pair back at once; otherwise it would be reserved for 20 minutes.
  request('POST', `/payments/${created.json('payment.id')}/cancel`, 'POST /payments/{id}/cancel', {
    token: buyer.token,
  });
}

// --- AI, only with AI=1 ------------------------------------------------------------

const ANGLES = ['side', 'toe', 'heel', 'sole', 'label', 'box'];
const AI_GIVE_UP_MS = 5 * 60_000;

export function aiCheck({ users }) {
  const { token } = nextUser(users);
  const { productId } = pickProduct(token);
  const draft = request('POST', '/listings', 'POST /listings', {
    token,
    body: { productId, sizeEu: 43, condition: 'used', priceCzk: 2_500 },
  });
  if (draft.status !== 201) return;
  const id = draft.json('id');
  for (const angle of ANGLES) {
    const parts = {
      full: http.file(photos.full, 'full.jpg', 'image/jpeg'),
      thumb: http.file(photos.thumb, 'thumb.jpg', 'image/jpeg'),
    };
    request('PUT', `/listings/${id}/photos/${angle}`, PHOTO, { token, body: { isForm: true, parts } });
  }
  const started = Date.now();
  const submitted = request('POST', `/listings/${id}/submit`, 'POST /listings/{id}/submit', {
    token,
    expected: [202],
  });
  if (submitted.status !== 202) return;
  aiDuration.add(waitForCheck(id, token, started));
}

function pickProduct(token) {
  const res = request('GET', '/products?limit=20', 'GET /products', { token });
  return { productId: pick(res.json('items')).id };
}

/** Until the check has an answer, whatever it says; a lost one counts with the whole time. */
function waitForCheck(listingId, token, started) {
  while (Date.now() - started < AI_GIVE_UP_MS) {
    sleep(3);
    const res = request('GET', `/listings/${listingId}/ai-checks`, 'GET /listings/{id}/ai-checks', { token });
    if (res.status === 200 && !['queued', 'running'].includes(res.json('items.0.status'))) break;
  }
  return Date.now() - started;
}
