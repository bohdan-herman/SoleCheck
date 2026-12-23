import { ApiErrorBody, Conversation, ConversationPage, MessagePage } from '@solecheck/contracts';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withRequestContext, withSystemContext, type RequestActor } from '../server/db/request-context.ts';
import { apiJson, withinOneMinute } from '../test/auth.ts';
import { bodyOf, get, open, post, send, startChat, type Chat } from '../test/chat.ts';
import { testPrisma } from '../test/db.ts';
import { createActiveListing, createDraft } from '../test/fixtures.ts';
import { signedIn, type Person } from '../test/sellers.ts';

/** plan.md M4.1: who sees a conversation, one message per clientMessageId, pages and reading. */
const prisma = testPrisma(4);
afterAll(() => prisma.$disconnect());

const system = <T>(fn: Parameters<typeof withSystemContext<T>>[1]) => withSystemContext(prisma, fn);
const as = (person: Person, role: 'customer' | 'admin' = 'customer'): RequestActor => ({
  kind: 'user',
  userId: person.id,
  role,
});

const MESSAGES = '/conversations/{conversationId}/messages';

async function errorOf(res: Response) {
  return `${res.status} ${ApiErrorBody.parse(await res.json()).error.code}`;
}

async function conversation(id: string, token: string) {
  return Conversation.parse(
    await bodyOf(await get(`/conversations/${id}`, token), 'get', '/conversations/{conversationId}'),
  );
}
async function list(token: string, query = '') {
  return ConversationPage.parse(
    await bodyOf(await get(`/conversations${query}`, token), 'get', '/conversations'),
  );
}
async function messages(id: string, token: string, query = '') {
  return MessagePage.parse(
    await bodyOf(await get(`/conversations/${id}/messages${query}`, token), 'get', MESSAGES),
  );
}
const read = (id: string, token: string, lastMessageId: string) =>
  apiJson(`/conversations/${id}/read`, { lastMessageId }, { token });

let stranger: Person;
let admin: Person;
beforeAll(async () => {
  [stranger, admin] = await Promise.all([signedIn(prisma), signedIn(prisma, { role: 'admin' })]);
});

describe('POST /conversations', () => {
  it('opens one conversation per buyer and listing, and then returns it', async () => {
    const chat = await startChat(prisma);
    const again = await open(chat.listingId, chat.buyer.token, 200);
    expect(again).toMatchObject({
      id: chat.id,
      myRole: 'buyer',
      buyer: { id: chat.buyer.id },
      seller: { id: chat.seller.id },
      listing: { id: chat.listingId, title: 'Nike Dunk Low „Test“', status: 'active', aiConditionScore: 9 },
      lastMessage: null,
      lastMessageAt: null,
      unreadCount: 0,
    });
    expect(JSON.stringify(again)).not.toContain('@example.test');
  });

  it('survives the same tap sent several times at once', async () => {
    const seller = await signedIn(prisma);
    const buyer = await signedIn(prisma);
    const { listing } = await createActiveListing(prisma, seller.id);
    const answers = await Promise.all(
      [1, 2, 3, 4].map(() => apiJson('/conversations', { listingId: listing.id }, { token: buyer.token })),
    );
    expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 200, 201]);
    const ids = await Promise.all(answers.map(async (res) => Conversation.parse(await res.json()).id));
    expect(new Set(ids).size).toBe(1);
  });

  it('refuses the own listing, one that is not public and one that does not exist', async () => {
    const seller = await signedIn(prisma);
    const { listing } = await createActiveListing(prisma, seller.id);
    const draft = await createDraft(prisma, seller.id);
    const attempt = async (listingId: string, token: string) =>
      errorOf(await apiJson('/conversations', { listingId }, { token }));
    expect(await attempt(listing.id, seller.token)).toBe('422 own_listing');
    expect(await attempt(draft.id, stranger.token)).toBe('404 not_found');
    expect(await attempt(crypto.randomUUID(), stranger.token)).toBe('404 not_found');
    expect(await attempt('nonsense', stranger.token)).toBe('400 validation_failed');
  });

  it('needs a session and a confirmed e-mail', async () => {
    const { listingId } = await startChat(prisma);
    const unverified = await signedIn(prisma, { emailVerified: false });
    expect(await errorOf(await apiJson('/conversations', { listingId }))).toBe('401 unauthenticated');
    expect(await errorOf(await apiJson('/conversations', { listingId }, { token: unverified.token }))).toBe(
      '403 email_not_verified',
    );
  });
});

describe('somebody else’s conversation', () => {
  let chat: Chat;
  let messageId: string;
  beforeAll(async () => {
    chat = await startChat(prisma);
    messageId = (await send(chat.id, chat.buyer.token, { body: 'Dobrý den' })).id;
  });

  it('is 404 for a stranger and for an admin without a report, in every operation', async () => {
    for (const { token } of [stranger, admin]) {
      for (const res of [
        await get(`/conversations/${chat.id}`, token),
        await get(`/conversations/${chat.id}/messages`, token),
        await get(`/conversations/${chat.id}/messages?after=${messageId}`, token),
        await post(chat.id, token, { body: 'x' }),
        await read(chat.id, token, messageId),
      ]) {
        expect(await errorOf(res)).toBe('404 not_found');
      }
      expect((await list(token)).items).toEqual([]);
    }
    expect((await get(`/conversations/${chat.id}`)).status).toBe(401);
    expect((await get('/conversations/not-an-id', stranger.token)).status).toBe(404);
  });

  it('stays 404 there for an admin even once a message in it is reported', async () => {
    const reported = await startChat(prisma);
    const { id } = await send(reported.id, reported.buyer.token, { body: 'Dobrý den' });
    await system((tx) => tx.message.update({ where: { id }, data: { reported: true } }));
    for (const path of ['', '/messages']) {
      expect((await get(`/conversations/${reported.id}${path}`, admin.token)).status).toBe(404);
    }
    expect((await list(admin.token)).items).toEqual([]);
  });

  it('is hidden by RLS as well, whatever a query forgets to ask', async () => {
    for (const actor of [as(stranger), as(admin, 'admin'), { kind: 'anonymous' } as const]) {
      const seen = await withRequestContext(prisma, actor, async (tx) => ({
        conversations: await tx.conversation.count({ where: { id: chat.id } }),
        messages: await tx.message.count({ where: { conversationId: chat.id } }),
        listing: await tx.$queryRaw`select * from app.conversation_listing(${chat.id}::uuid)`,
      }));
      expect(seen).toEqual({ conversations: 0, messages: 0, listing: [] });
    }
  });

  it('cannot be opened in somebody’s name or with a made-up seller', async () => {
    const other = await signedIn(prisma);
    const { listing } = await createActiveListing(prisma, chat.seller.id);
    const draft = await createDraft(prisma, chat.seller.id);
    const insert = (listingId: string, buyerId: string, sellerId: string) =>
      withRequestContext(prisma, as(stranger), (tx) =>
        tx.conversation.createMany({ data: [{ listingId, buyerId, sellerId }] }),
      );
    await expect(insert(listing.id, chat.buyer.id, chat.seller.id)).rejects.toThrow(/row-level security/);
    await expect(insert(listing.id, stranger.id, other.id)).rejects.toThrow(/row-level security/);
    await expect(insert(draft.id, stranger.id, chat.seller.id)).rejects.toThrow(/row-level security/);
  });
});

describe('POST /conversations/{id}/messages', () => {
  it('stores the message and moves the conversation', async () => {
    const chat = await startChat(prisma);
    const clientMessageId = crypto.randomUUID();
    const sent = await send(chat.id, chat.buyer.token, { clientMessageId, body: '  Je cena konečná? ' });
    expect(sent).toMatchObject({
      conversationId: chat.id,
      senderId: chat.buyer.id,
      clientMessageId,
      body: 'Je cena konečná?',
      imageUrl: null,
      readAt: null,
      isHidden: false,
      reportedByMe: false,
    });
    const seen = await conversation(chat.id, chat.seller.token);
    expect(seen).toMatchObject({
      myRole: 'seller',
      lastMessage: { id: sent.id },
      lastMessageAt: sent.createdAt,
      unreadCount: 1,
    });
    expect((await conversation(chat.id, chat.buyer.token)).unreadCount).toBe(0);
  });

  it('answers a repeated request with the first message', async () => {
    const chat = await startChat(prisma);
    const input = { clientMessageId: crypto.randomUUID(), body: 'Ahoj' };
    const first = await send(chat.id, chat.buyer.token, input);
    await send(chat.id, chat.seller.token, { body: 'Dobrý den' });
    const before = await conversation(chat.id, chat.buyer.token);
    expect(await send(chat.id, chat.buyer.token, input, 200)).toEqual(first);
    // Nothing has moved: the last message is still the seller's.
    expect(await conversation(chat.id, chat.buyer.token)).toEqual(before);
  });

  it('makes one message of requests racing with the same id', async () => {
    const chat = await startChat(prisma);
    for (let round = 0; round < 5; round += 1) {
      const input = { clientMessageId: crypto.randomUUID(), body: `Zpráva ${round}` };
      const answers = await Promise.all([1, 2, 3, 4].map(() => post(chat.id, chat.buyer.token, input)));
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 200, 200, 201]);
      const bodies = await Promise.all(answers.map((res) => res.json()));
      expect(new Set(bodies.map((body) => JSON.stringify(body))).size).toBe(1);
    }
    expect(await system((tx) => tx.message.count({ where: { conversationId: chat.id } }))).toBe(5);
  });

  it('refuses a used id for another text or in another conversation, and tells nothing about either', async () => {
    const chat = await startChat(prisma);
    const other = await startChat(prisma);
    const clientMessageId = crypto.randomUUID();
    await send(chat.id, chat.buyer.token, { clientMessageId, body: 'Původní text' });
    // The same buyer in a second conversation.
    const { listing } = await createActiveListing(prisma, other.seller.id);
    const second = await open(listing.id, chat.buyer.token);
    for (const [id, body] of [
      [chat.id, 'Jiný text'],
      [second.id, 'Původní text'],
    ] as const) {
      const res = await post(id, chat.buyer.token, { clientMessageId, body });
      expect(res.status).toBe(400);
      const text = await res.text();
      expect(text).toContain('clientMessageId');
      expect(text).not.toContain('Původní');
    }
    expect(await system((tx) => tx.message.count({ where: { conversationId: second.id } }))).toBe(0);
    // Ids belong to their sender: the seller's equal one is another message.
    await send(chat.id, chat.seller.token, { clientMessageId, body: 'Odpověď' });
  });

  it.each([
    ['nothing', {}],
    ['a blank text', { body: ' \n ' }],
    ['a text too long', { body: 'a'.repeat(2001) }],
    ['a made-up photo', { imageKey: `chat/${crypto.randomUUID()}/${crypto.randomUUID()}.jpg` }],
    ['no id', { clientMessageId: undefined, body: 'x' }],
    ['a sender', { body: 'x', senderId: crypto.randomUUID() }],
  ])('refuses %s', async (_, input) => {
    const chat = await startChat(prisma);
    expect(await errorOf(await post(chat.id, chat.buyer.token, input))).toBe('400 validation_failed');
  });

  it('needs a confirmed e-mail and slows a flood down', { timeout: 40_000 }, async () => {
    const chat = await startChat(prisma);
    await system((tx) => tx.user.update({ where: { id: chat.buyer.id }, data: { emailVerified: false } }));
    expect(await errorOf(await post(chat.id, chat.buyer.token, { body: 'x' }))).toBe(
      '403 email_not_verified',
    );

    await withinOneMinute();
    const statuses: number[] = [];
    for (let n = 0; n < 31; n += 1) {
      const res = await post(chat.id, chat.seller.token, { body: `Zpráva ${n}` });
      if (res.status === 429) expect(res.headers.get('retry-after')).toBe('60');
      await res.arrayBuffer();
      statuses.push(res.status);
    }
    expect(statuses.slice(0, 30).every((status) => status === 201)).toBe(true);
    expect(statuses.at(-1)).toBe(429);
  });
});

describe('GET /conversations/{id}/messages', () => {
  it('pages back from the newest and forward from an id, without gaps', async () => {
    const chat = await startChat(prisma);
    const ids: string[] = [];
    for (let n = 0; n < 7; n += 1) {
      const { token } = n % 2 === 0 ? chat.buyer : chat.seller;
      ids.push((await send(chat.id, token, { body: `${n}` })).id);
    }
    expect([...ids].sort()).toEqual(ids);

    const back = [];
    let cursor: string | null = null;
    do {
      const query: string = `?limit=3${cursor === null ? '' : `&cursor=${encodeURIComponent(cursor)}`}`;
      const page = await messages(chat.id, chat.buyer.token, query);
      back.push(...page.items.map(({ id }) => id));
      cursor = page.nextCursor;
    } while (cursor !== null);
    expect(back).toEqual([...ids].reverse());

    const after = `?limit=3&after=${ids[1] ?? ''}`;
    const first = await messages(chat.id, chat.buyer.token, after);
    expect(first.items.map(({ id }) => id)).toEqual(ids.slice(2, 5));
    const rest = await messages(
      chat.id,
      chat.buyer.token,
      `${after}&cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
    );
    expect(rest.items.map(({ id }) => id)).toEqual(ids.slice(5));
    expect(rest.nextCursor).toBeNull();
    // A cursor of one direction or conversation means nothing in another.
    const foreign = await get(
      `/conversations/${chat.id}/messages?cursor=${encodeURIComponent(first.nextCursor ?? '')}`,
      chat.buyer.token,
    );
    expect(foreign.status).toBe(400);
  });

  it('numbers messages in the order they become visible, also when both write at once', async () => {
    const chat = await startChat(prisma);
    let last = (await send(chat.id, chat.buyer.token, { body: 'start' })).id;
    for (let round = 0; round < 5; round += 1) {
      const writes = [chat.buyer, chat.seller, chat.buyer, chat.seller].map(({ token }) =>
        send(chat.id, token, { body: 'souběžně' }),
      );
      const seen: string[] = [];
      const catchUp = async () => {
        const { items } = await messages(chat.id, chat.buyer.token, `?after=${last}`);
        for (const { id } of items) {
          expect(id > last).toBe(true);
          last = id;
          seen.push(id);
        }
      };
      // Somebody catching up in the meantime must not miss anything.
      for (const write of writes) {
        await catchUp();
        await write;
      }
      await catchUp();
      expect(seen).toHaveLength(4);
    }
  });
});

describe('POST /conversations/{id}/read', () => {
  it('marks incoming messages up to the given one, never the own ones', async () => {
    const chat = await startChat(prisma);
    const own = await send(chat.id, chat.seller.token, { body: 'moje' });
    const first = await send(chat.id, chat.buyer.token, { body: '1' });
    const second = await send(chat.id, chat.buyer.token, { body: '2' });
    expect((await read(chat.id, chat.seller.token, first.id)).status).toBe(204);

    const { items } = await messages(chat.id, chat.buyer.token);
    const readAt = new Map(items.map((message) => [message.id, message.readAt]));
    expect(readAt.get(first.id)).not.toBeNull();
    expect(readAt.get(second.id)).toBeNull();
    expect(readAt.get(own.id)).toBeNull();
    expect((await conversation(chat.id, chat.seller.token)).unreadCount).toBe(1);

    // Reading again keeps the first time.
    await read(chat.id, chat.seller.token, second.id);
    const again = await messages(chat.id, chat.buyer.token);
    expect(again.items.find(({ id }) => id === first.id)?.readAt).toBe(readAt.get(first.id));
    expect((await conversation(chat.id, chat.seller.token)).unreadCount).toBe(0);
  });

  it('knows only messages of this conversation', async () => {
    const [chat, other] = [await startChat(prisma), await startChat(prisma)];
    const foreign = await send(other.id, other.buyer.token, { body: 'x' });
    expect((await read(chat.id, chat.buyer.token, foreign.id)).status).toBe(404);
    expect((await read(chat.id, chat.buyer.token, crypto.randomUUID())).status).toBe(404);
  });
});

describe('GET /conversations', () => {
  it('lists both roles, the last written to first, and leaves out what nobody has written into', async () => {
    const me = await signedIn(prisma);
    const { listing: mine } = await createActiveListing(prisma, me.id);
    const [buyer, seller] = [await signedIn(prisma), await signedIn(prisma)];
    const selling = await open(mine.id, buyer.token);
    const buying = await open((await createActiveListing(prisma, seller.id)).listing.id, me.token);
    const silent = await open((await createActiveListing(prisma, seller.id)).listing.id, me.token);
    await send(selling.id, buyer.token, { body: 'první' });
    await send(buying.id, me.token, { body: 'druhá' });

    const all = await list(me.token);
    expect(all.items.map(({ id, myRole }) => [id, myRole])).toEqual([
      [buying.id, 'buyer'],
      [selling.id, 'seller'],
    ]);
    expect(all.items.map(({ id }) => id)).not.toContain(silent.id);
    expect(all.items[1]).toMatchObject({ unreadCount: 1, lastMessage: { body: 'první' } });

    await send(selling.id, me.token, { body: 'třetí' });
    const first = await list(me.token, '?limit=1');
    expect(first.items.map(({ id }) => id)).toEqual([selling.id]);
    const second = await list(me.token, `?limit=1&cursor=${encodeURIComponent(first.nextCursor ?? '')}`);
    expect(second.items.map(({ id }) => id)).toEqual([buying.id]);
    expect(second.nextCursor).toBeNull();
  });

  it('keeps the pair in sight for its buyer after it has left the shop, without saying why', async () => {
    const chat = await startChat(prisma);
    await send(chat.id, chat.buyer.token, { body: 'Ahoj' });
    expect((await conversation(chat.id, chat.buyer.token)).listing.thumbUrl).not.toBeNull();
    for (const status of ['draft', 'checking', 'rejected'] as const) {
      // As an admin, because only one may reject.
      await system((tx) => tx.listing.update({ where: { id: chat.listingId }, data: { status } }));
      expect((await conversation(chat.id, chat.seller.token)).listing.status).toBe(status);
      const [seen] = (await list(chat.buyer.token)).items;
      expect(seen?.listing).toMatchObject({ status: 'withdrawn', thumbUrl: null, priceCzk: 2_500 });
    }
    // The conversation goes on.
    await send(chat.id, chat.buyer.token, { body: 'Bude ještě v prodeji?' });
    await open(chat.listingId, chat.buyer.token, 200);
  });
});

describe('a message hidden by an admin', () => {
  it('is empty everywhere, also as the last one in the list and in a repeated answer', async () => {
    const chat = await startChat(prisma);
    const input = { clientMessageId: crypto.randomUUID(), body: 'Tajný text' };
    const { id } = await send(chat.id, chat.seller.token, input);
    await system((tx) =>
      tx.message.update({ where: { id }, data: { reported: true, hiddenAt: new Date() } }),
    );
    for (const { token } of [chat.buyer, chat.seller]) {
      const answers = [
        (await messages(chat.id, token)).items[0],
        (await conversation(chat.id, token)).lastMessage,
        (await list(token)).items[0]?.lastMessage,
      ];
      for (const message of answers) {
        expect(message).toMatchObject({ id, body: null, imageUrl: null, isHidden: true });
      }
    }
    expect(await send(chat.id, chat.seller.token, input, 200)).toMatchObject({ body: null, isHidden: true });
  });

  it('never tells the sender that somebody has reported it', async () => {
    const chat = await startChat(prisma);
    const { id } = await send(chat.id, chat.seller.token, { body: 'Text' });
    const before = await messages(chat.id, chat.seller.token);
    await system((tx) => tx.message.update({ where: { id }, data: { reported: true } }));
    expect(await messages(chat.id, chat.seller.token)).toEqual(before);
    expect((await messages(chat.id, chat.buyer.token)).items[0]?.reportedByMe).toBe(true);
  });
});
