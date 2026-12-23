import {
  AdminReportItem,
  AdminReportsPage,
  ApiErrorBody,
  Badges,
  MessagePage,
  MessageReport,
  type ReportStatus,
} from '@solecheck/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { encodeCursor, queryFingerprint } from '../server/catalog/cursor.ts';
import { withRequestContext, withSystemContext, type RequestActor } from '../server/db/request-context.ts';
import { apiJson } from '../test/auth.ts';
import { bodyOf, get, getMedia, imageKeyOf, open, send, startChat, type Chat } from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';
import { connect, eventually } from '../test/sockets.ts';

/** plan.md M4.6: who may report what, what an admin sees of a conversation, and what a decision does. */
const prisma = testPrisma(4);
afterAll(() => prisma.$disconnect());

const REPORT = '/messages/{messageId}/report';
const LIST = '/admin/reports';
const ITEM = '/admin/reports/{reportId}';

const as = (person: Person, role: 'customer' | 'admin'): RequestActor => ({
  kind: 'user',
  userId: person.id,
  role,
});
async function errorOf(res: Response) {
  return `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
}

let stranger: Person;
let admin: Person;
let otherAdmin: Person;
beforeAll(async () => {
  [stranger, admin, otherAdmin] = await Promise.all([
    signedIn(prisma),
    signedIn(prisma, { role: 'admin' }),
    signedIn(prisma, { role: 'admin' }),
  ]);
});

const report = (messageId: string, token: string, input: unknown = { reason: 'spam' }) =>
  apiJson(`/messages/${messageId}/report`, input, { token });
async function reported(messageId: string, token: string, input?: unknown, status = 201) {
  return MessageReport.parse(await bodyOf(await report(messageId, token, input), 'post', REPORT, status));
}
const resolve = (reportId: string, action: string, token = admin.token) =>
  apiJson(`/admin/reports/${reportId}/resolve`, { action }, { token });
async function resolved(reportId: string, action: string) {
  return MessageReport.parse(await bodyOf(await resolve(reportId, action), 'post', `${ITEM}/resolve`));
}
async function detail(reportId: string, token = admin.token) {
  return AdminReportItem.parse(await bodyOf(await get(`/admin/reports/${reportId}`, token), 'get', ITEM));
}
/** The clock of Docker may be a little behind ours. */
const STARTED = new Date(Date.now() - 60_000).toISOString();

/** The reports of this run, page by page: the local database keeps those of the earlier ones. */
async function recent(statuses: ReportStatus[] = [], token = admin.token, limit = 50) {
  const items: AdminReportItem[] = [];
  // Open ones start with the oldest, so the first page is asked for from the start of the run.
  const start = { key: STARTED.replace('Z', '000Z'), id: '00000000-0000-7000-8000-000000000000' };
  const isQueue = statuses.join() === 'open';
  let cursor = isQueue ? encodeCursor(await queryFingerprint({ status: statuses }), start) : null;
  do {
    const query = new URLSearchParams({ limit: String(limit) });
    for (const status of statuses) query.append('status', status);
    if (cursor !== null) query.set('cursor', cursor);
    const body = await bodyOf(await get(`${LIST}?${query.toString()}`, token), 'get', LIST);
    const page = AdminReportsPage.parse(body);
    items.push(...page.items);
    cursor = page.items.some(({ report }) => report.createdAt < STARTED) ? null : page.nextCursor;
  } while (cursor !== null);
  return items;
}
const messagesOf = async (chat: Chat, token: string) =>
  MessagePage.parse(await (await get(`/conversations/${chat.id}/messages`, token)).json()).items;

/** A chat whose seller has written one message that its buyer has reported. */
async function reportedChat(body = 'Pošlete peníze předem') {
  const chat = await startChat(prisma);
  const message = await send(chat.id, chat.seller.token, { body });
  const { id } = await reported(message.id, chat.buyer.token);
  return { chat, message, reportId: id };
}

describe('POST /messages/{id}/report', () => {
  it('stores one report of the recipient; a repeated one returns it unchanged', async () => {
    const chat = await startChat(prisma);
    const { id } = await send(chat.id, chat.seller.token, { body: 'Text' });
    const first = await reported(id, chat.buyer.token, { reason: 'scam', note: '  chce platbu mimo  ' });
    expect(first).toMatchObject({ messageId: id, reason: 'scam', note: 'chce platbu mimo', status: 'open' });
    expect(await reported(id, chat.buyer.token, { reason: 'spam' }, 200)).toEqual(first);
    expect((await messagesOf(chat, chat.buyer.token))[0]?.reportedByMe).toBe(true);
  });

  it('makes one report of several taps at once', async () => {
    const chat = await startChat(prisma);
    const { id } = await send(chat.id, chat.buyer.token, { body: 'Text' });
    const answers = await Promise.all(Array.from({ length: 5 }, () => report(id, chat.seller.token)));
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 200, 200, 201]);
    const ids = await Promise.all(answers.map(async (res) => MessageReport.parse(await res.json()).id));
    expect(new Set(ids).size).toBe(1);
  });

  it('is only for the recipient', async () => {
    const chat = await startChat(prisma);
    const { id } = await send(chat.id, chat.seller.token, { body: 'Text' });
    expect(await errorOf(await report(id, chat.seller.token))).toBe('422 own_message');
    for (const { token } of [stranger, admin]) {
      expect(await errorOf(await report(id, token))).toBe('404 not_found');
    }
    expect(await errorOf(await report(crypto.randomUUID(), chat.buyer.token))).toBe('404 not_found');
    expect((await apiJson(`/messages/${id}/report`, { reason: 'spam' })).status).toBe(401);
    for (const input of [{}, { reason: 'rude' }, { reason: 'spam', note: 'x'.repeat(501) }]) {
      expect(await errorOf(await report(id, chat.buyer.token, input))).toBe('400 validation_failed');
    }
    expect((await messagesOf(chat, chat.buyer.token))[0]?.reportedByMe).toBe(false);
  });

  it('leaves the sender in the dark: in REST, over the WebSocket and in every number', async () => {
    const chat = await startChat(prisma);
    const { id } = await send(chat.id, chat.seller.token, { body: 'Text' });
    const phone = await connect(chat.seller.token);
    const state = async () => ({
      messages: await messagesOf(chat, chat.seller.token),
      list: await (await get('/conversations', chat.seller.token)).json(),
      badges: await (await get('/me/badges', chat.seller.token)).json(),
    });
    const before = await state();
    const { id: reportId } = await reported(id, chat.buyer.token);
    expect(await state()).toEqual(before);
    await resolved(reportId, 'resolve');
    expect(await state()).toEqual(before);
    expect(phone.events.map(({ type }) => type)).toEqual(['hello']);
    phone.socket.close();
  });
});

describe('the queue of reports', () => {
  it('is for administrators', async () => {
    const { reportId, chat } = await reportedChat();
    for (const token of [chat.buyer.token, chat.seller.token, stranger.token]) {
      expect(await errorOf(await get(LIST, token))).toBe('403 forbidden');
      expect(await errorOf(await get(`${LIST}/${reportId}`, token))).toBe('403 forbidden');
      expect(await errorOf(await resolve(reportId, 'hide_message', token))).toBe('403 forbidden');
    }
    expect((await get(LIST)).status).toBe(401);
    expect(await errorOf(await get(`${LIST}/${crypto.randomUUID()}`, admin.token))).toBe('404 not_found');
  });

  it('gives open ones from the oldest and closed ones from the newest, page by page', async () => {
    const chats = [await reportedChat('a'), await reportedChat('b'), await reportedChat('c')];
    const ids = chats.map(({ reportId }) => reportId);
    const mine = (items: AdminReportItem[]) =>
      items.map((item) => item.report.id).filter((id) => ids.includes(id));
    expect(mine(await recent(['open'], admin.token, 2))).toEqual(ids);
    expect(mine(await recent([], admin.token, 2))).toEqual([...ids].reverse());
    await resolved(ids[0] ?? '', 'resolve');
    await resolved(ids[1] ?? '', 'hide_message');
    expect(mine(await recent(['open']))).toEqual([ids[2]]);
    expect(mine(await recent(['resolved']))).toEqual([ids[0]]);
    expect(mine(await recent(['message_hidden']))).toEqual([ids[1]]);
    // «Vyřízené»: both closed ones in one list, also page by page.
    expect(mine(await recent(['resolved', 'message_hidden'], admin.token, 1))).toEqual([ids[1], ids[0]]);
    expect(await errorOf(await get(`${LIST}?status=dismissed`, admin.token))).toBe('400 validation_failed');
  });

  it('says who and what, without an e-mail or anything else about the people', async () => {
    const { chat, message, reportId } = await reportedChat();
    const item = await detail(reportId);
    expect(item).toMatchObject({
      report: { id: reportId, status: 'open' },
      message: { id: message.id, body: 'Pošlete peníze předem', reportedByMe: false },
      context: [],
      reporter: { id: chat.buyer.id },
      sender: { id: chat.seller.id },
      listingId: chat.listingId,
    });
    expect((await recent(['open'])).find(({ report }) => report.id === reportId)).toEqual(item);
    expect(JSON.stringify(item)).not.toContain('@example.test');
  });

  it('hides a report from an admin it is about', async () => {
    const seller = await signedIn(prisma, { role: 'admin' });
    const buyer = await signedIn(prisma);
    const { listing } = await createActiveListing(prisma, seller.id);
    const { id } = await open(listing.id, buyer.token);
    const message = await send(id, seller.token, { body: 'Text' });
    const queue = async (token: string) =>
      Badges.parse(await (await get('/me/badges', token)).json()).adminQueues?.reports ?? 0;
    const before = await queue(seller.token);
    const { id: reportId } = await reported(message.id, buyer.token);
    expect(await queue(seller.token)).toBe(before);
    expect((await recent(['open'], seller.token)).map(({ report }) => report.id)).not.toContain(reportId);
    expect(await errorOf(await get(`${LIST}/${reportId}`, seller.token))).toBe('404 not_found');
    expect(await errorOf(await resolve(reportId, 'resolve', seller.token))).toBe('404 not_found');
    expect((await detail(reportId)).message.id).toBe(message.id);
  });
});

describe('what an admin sees of a conversation', () => {
  it('is the reported message and at most five on each side, in order', async () => {
    const chat = await startChat(prisma);
    const ids: string[] = [];
    for (let n = 0; n < 15; n += 1) {
      const { token } = n % 2 === 0 ? chat.seller : chat.buyer;
      ids.push((await send(chat.id, token, { body: `zpráva ${n}` })).id);
    }
    const { id } = await reported(ids[8] ?? '', chat.buyer.token);
    const { context } = await detail(id);
    expect(context.map(({ body }) => body)).toEqual(
      [3, 4, 5, 6, 7, 9, 10, 11, 12, 13].map((n) => `zpráva ${n}`),
    );
    // At the beginning there is less before it, and not more after it instead.
    const early = await reported(ids[2] ?? '', chat.buyer.token);
    expect((await detail(early.id)).context.map(({ body }) => body)).toEqual(
      [0, 1, 3, 4, 5, 6, 7].map((n) => `zpráva ${n}`),
    );
    const listed = (await recent(['open'])).find(({ report }) => report.id === id);
    expect(listed?.context).toEqual(context);
  });

  it('never comes from another conversation, also one of the same people', async () => {
    const { chat, reportId } = await reportedChat();
    const { listing } = await createActiveListing(prisma, chat.seller.id);
    const { id: other } = await open(listing.id, chat.buyer.token);
    await send(other, chat.seller.token, { body: 'jiná konverzace' });
    expect((await detail(reportId)).context).toEqual([]);
    expect(JSON.stringify(await recent())).not.toContain('jiná konverzace');
    // By the service and by RLS: the other one has no report.
    for (const path of [`/conversations/${other}`, `/conversations/${other}/messages`]) {
      expect(await errorOf(await get(path, admin.token))).toBe('404 not_found');
    }
    const seen = await withRequestContext(prisma, as(admin, 'admin'), async (tx) => ({
      other: await tx.message.count({ where: { conversationId: other } }),
      reported: await tx.message.count({ where: { conversationId: chat.id } }),
    }));
    expect(seen).toEqual({ other: 0, reported: 1 });
  });

  it('includes the photo of the message, until it is hidden', async () => {
    const chat = await startChat(prisma);
    const imageKey = await imageKeyOf(chat.id, chat.seller.token);
    const message = await send(chat.id, chat.seller.token, { imageKey });
    expect((await getMedia(imageKey, admin.token)).status).toBe(404);
    const { id } = await reported(message.id, chat.buyer.token);
    expect((await detail(id)).message.imageUrl).toContain('/media/');
    expect((await getMedia(imageKey, admin.token)).status).toBe(200);
    await resolved(id, 'hide_message');
    expect((await detail(id)).message).toMatchObject({ body: null, imageUrl: null, isHidden: true });
    for (const { token } of [admin, chat.buyer, chat.seller]) {
      expect((await getMedia(imageKey, token)).status).toBe(404);
    }
  });
});

describe('a decision', () => {
  const rowsOf = (reportId: string, messageId: string) =>
    withSystemContext(prisma, async (tx) => {
      // Only admins read the log, the system context as well.
      await tx.$executeRaw`select set_config('app.user_id', ${admin.id}, true), set_config('app.role', 'admin', true)`;
      return {
        report: await tx.messageReport.findUniqueOrThrow({ where: { id: reportId } }),
        message: await tx.message.findUniqueOrThrow({ where: { id: messageId } }),
        audit: await tx.auditLog.findMany({ where: { targetType: 'message_report', targetId: reportId } }),
      };
    });

  it('«Skrýt zprávu» takes the message from both people at once, and is on record', async () => {
    const { chat, message, reportId } = await reportedChat('Tajný text');
    const [sender, recipient, deskAdmin] = await Promise.all([
      connect(chat.seller.token),
      connect(chat.buyer.token),
      connect(admin.token),
    ]);
    expect(await resolved(reportId, 'hide_message')).toMatchObject({
      id: reportId,
      status: 'message_hidden',
    });
    await eventually(() => {
      for (const device of [sender, recipient]) {
        expect(device.got('message.hidden')).toEqual([{ conversationId: chat.id, messageId: message.id }]);
      }
      expect(deskAdmin.got('badges')).not.toHaveLength(0);
    });
    expect(deskAdmin.got('message.hidden')).toEqual([]);
    for (const { token } of [chat.seller, chat.buyer]) {
      expect((await messagesOf(chat, token))[0]).toMatchObject({ body: null, isHidden: true });
    }
    const { report, message: row, audit } = await rowsOf(reportId, message.id);
    expect(report.resolvedBy).toBe(admin.id);
    expect(row.hiddenAt).not.toBeNull();
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      actorId: admin.id,
      action: 'report.resolve',
      data: { action: 'hide_message', messageId: message.id, reason: 'spam' },
    });
    expect(JSON.stringify(audit)).not.toContain('Tajný');
    for (const { socket } of [sender, recipient, deskAdmin]) socket.close();
  });

  it('«Vyřešeno» closes the report and leaves the message', async () => {
    const { chat, message, reportId } = await reportedChat();
    expect(await resolved(reportId, 'resolve')).toMatchObject({ status: 'resolved' });
    expect((await messagesOf(chat, chat.seller.token))[0]?.body).toBe(message.body);
    expect((await rowsOf(reportId, message.id)).audit).toHaveLength(1);
  });

  it('counts once: the same again is the same answer, another one is refused', async () => {
    const { message, reportId } = await reportedChat();
    const first = await resolved(reportId, 'resolve');
    expect(await resolved(reportId, 'resolve')).toEqual(first);
    expect(await errorOf(await resolve(reportId, 'hide_message'))).toBe('409 invalid_state');
    expect(await errorOf(await resolve(reportId, 'resolve', otherAdmin.token))).toBe('409 invalid_state');
    const rows = await rowsOf(reportId, message.id);
    expect(rows.audit).toHaveLength(1);
    expect(rows.message.hiddenAt).toBeNull();
    expect(await errorOf(await resolve(reportId, 'block'))).toBe('400 validation_failed');
  });

  it('is one, when two admins decide at the same moment', async () => {
    const { message, reportId } = await reportedChat();
    const answers = await Promise.all([
      resolve(reportId, 'resolve'),
      resolve(reportId, 'hide_message', otherAdmin.token),
    ]);
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 409]);
    const rows = await rowsOf(reportId, message.id);
    expect(rows.audit).toHaveLength(1);
    expect(rows.message.hiddenAt !== null).toBe(rows.report.status === 'message_hidden');
  });
});
