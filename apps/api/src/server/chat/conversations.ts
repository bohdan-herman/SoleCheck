import type { Conversation, ConversationPage, ListConversationsQuery } from '@solecheck/contracts';
import { pairTitle } from '@solecheck/domain';
import { z } from 'zod';
import type { Message as MessageRow } from '../../generated/prisma/client.ts';
import { Prisma } from '../../generated/prisma/client.ts';
import { decodeCursor, encodeCursor, queryFingerprint } from '../catalog/cursor.ts';
import { getPublicProfiles } from '../catalog/public-profile.ts';
import type { Tx } from '../db/request-context.ts';
import { mediaUrl } from '../media/keys.ts';
import { ApiError } from '../security/errors.ts';
import { toMessage } from './message.ts';

/** Who is asking, and where the photos of the answer live. */
export type ChatContext = { userId: string; publicApiUrl: string };

/** Microseconds matter: a page must not swallow a conversation of the same millisecond. */
const Timestamp = z.string().regex(/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const Position = z.object({ key: Timestamp.pipe(z.iso.datetime()), id: z.uuid() });

const Row = z.object({
  id: z.uuid(),
  buyerId: z.uuid(),
  sellerId: z.uuid(),
  lastMessageAt: z.date().nullable(),
  createdAt: z.date(),
  listingId: z.uuid(),
  brand: z.string(),
  model: z.string(),
  colorway: z.string(),
  sizeEu: z.number(),
  priceCzk: z.number().int(),
  status: z.enum(['draft', 'checking', 'active', 'sold', 'rejected', 'withdrawn']),
  isReserved: z.boolean(),
  thumbKey: z.string().nullable(),
  aiConditionScore: z.number().int().nullable(),
  lastMessageId: z.uuid().nullable(),
  unreadCount: z.number().int(),
});
type Row = z.infer<typeof Row>;

/** Conversations of the caller by id, in no particular order. */
export function buildConversationRows(userId: string, ids: readonly string[]): Prisma.Sql {
  return Prisma.sql`
    select c.id, c.buyer_id as "buyerId", c.seller_id as "sellerId",
           c.last_message_at as "lastMessageAt", c.created_at as "createdAt",
           l.id as "listingId", l.brand, l.model, l.colorway, l.size_eu as "sizeEu",
           l.price_czk as "priceCzk", l.status, l.is_reserved as "isReserved", l.thumb_key as "thumbKey",
           l.ai_condition_score as "aiConditionScore",
           (select m.id from public.messages m where m.conversation_id = c.id
            order by m.id desc limit 1) as "lastMessageId",
           (select count(*)::int from public.messages m
            where m.conversation_id = c.id and m.sender_id <> ${userId}::uuid and m.read_at is null
           ) as "unreadCount"
    from public.conversations c cross join lateral app.conversation_listing(c.id) l
    where c.id = any(${[...ids]}::uuid[]) and ${userId}::uuid in (c.buyer_id, c.seller_id)`;
}

async function readLastMessages(tx: Tx, rows: readonly Row[]): Promise<ReadonlyMap<string, MessageRow>> {
  const ids = rows.flatMap(({ lastMessageId }) => (lastMessageId === null ? [] : [lastMessageId]));
  if (ids.length === 0) return new Map();
  const messages = await tx.message.findMany({ where: { id: { in: ids } } });
  return new Map(messages.map((message) => [message.id, message]));
}

/** The conversations with these ids, in this order; what is not the caller's is missing. */
async function readConversations(
  tx: Tx,
  { userId, publicApiUrl }: ChatContext,
  ids: readonly string[],
): Promise<Conversation[]> {
  if (ids.length === 0) return [];
  const rows = z.array(Row).parse(await tx.$queryRaw(buildConversationRows(userId, ids)));
  const messages = await readLastMessages(tx, rows);
  const profiles = await getPublicProfiles(
    tx,
    rows.flatMap(({ buyerId, sellerId }) => [buyerId, sellerId]),
  );
  const profileOf = (id: string) => {
    const profile = profiles.get(id);
    if (!profile) throw new Error('participant has no profile');
    return profile;
  };
  const byId = new Map(
    rows.map((row): [string, Conversation] => {
      const last = row.lastMessageId === null ? undefined : messages.get(row.lastMessageId);
      return [
        row.id,
        {
          id: row.id,
          listing: {
            id: row.listingId,
            title: pairTitle(row),
            sizeEu: row.sizeEu,
            priceCzk: row.priceCzk,
            status: row.status,
            isReserved: row.isReserved,
            thumbUrl: row.thumbKey === null ? null : mediaUrl(publicApiUrl, row.thumbKey),
            aiConditionScore: row.aiConditionScore,
          },
          buyer: profileOf(row.buyerId),
          seller: profileOf(row.sellerId),
          myRole: row.buyerId === userId ? 'buyer' : 'seller',
          lastMessage: last ? toMessage(last, userId, publicApiUrl) : null,
          lastMessageAt: row.lastMessageAt?.toISOString() ?? null,
          unreadCount: row.unreadCount,
          createdAt: row.createdAt.toISOString(),
        },
      ];
    }),
  );
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** `GET /conversations/{id}`: for its two participants; anybody else gets 404, admins included. */
export async function getConversation(
  tx: Tx,
  ctx: ChatContext,
  conversationId: string,
): Promise<Conversation> {
  const [conversation] = await readConversations(tx, ctx, [conversationId]);
  if (!conversation) throw new ApiError(404, 'not_found');
  return conversation;
}

/**
 * One page of keys. Two index scans merged rather than one with OR: a page
 * then reads at most twice its length, however many conversations there are.
 */
export function buildConversationKeys(
  userId: string,
  at: z.infer<typeof Position> | null,
  limit: number,
): Prisma.Sql {
  const side = (column: Prisma.Sql) => Prisma.sql`
    (select c.id, c.last_message_at from public.conversations c
     where ${column} = ${userId}::uuid and c.last_message_at is not null
       ${at ? Prisma.sql`and (c.last_message_at, c.id) < (${at.key}::timestamptz, ${at.id}::uuid)` : Prisma.empty}
     order by c.last_message_at desc, c.id desc limit ${limit})`;
  return Prisma.sql`
    select k.id, to_char(k.last_message_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as key
    from (${side(Prisma.sql`c.buyer_id`)} union all ${side(Prisma.sql`c.seller_id`)}) k
    order by k.last_message_at desc, k.id desc limit ${limit}`;
}

/**
 * `GET /conversations`: as buyer and as seller, the last written to first. One
 * nobody has written into yet is not listed: its buyer has only opened it.
 */
export async function listConversations(
  tx: Tx,
  ctx: ChatContext,
  query: ListConversationsQuery,
): Promise<ConversationPage> {
  const fingerprint = await queryFingerprint(query);
  const at = query.cursor === undefined ? null : decodeCursor(query.cursor, fingerprint, Position);
  const keys = z
    .array(Position)
    .parse(await tx.$queryRaw(buildConversationKeys(ctx.userId, at, query.limit + 1)));
  const page = keys.slice(0, query.limit);
  const last = page.at(-1);
  return {
    items: await readConversations(
      tx,
      ctx,
      page.map(({ id }) => id),
    ),
    nextCursor: last && keys.length > query.limit ? encodeCursor(fingerprint, last) : null,
  };
}

/**
 * `POST /conversations`: one per buyer and listing. The existing one is
 * returned whatever has become of the listing; a new one needs a public
 * listing of somebody else.
 */
export async function openConversation(
  tx: Tx,
  ctx: ChatContext,
  listingId: string,
): Promise<{ conversation: Conversation; created: boolean }> {
  const buyerId = ctx.userId;
  const existing = () =>
    tx.conversation.findUnique({
      where: { listingId_buyerId: { listingId, buyerId } },
      select: { id: true },
    });
  const found = await existing();
  if (found) return { conversation: await getConversation(tx, ctx, found.id), created: false };

  const listing = await tx.listing.findUnique({
    where: { id: listingId },
    select: { sellerId: true, status: true },
  });
  if (listing?.sellerId === buyerId) throw new ApiError(422, 'own_listing');
  if (!listing || (listing.status !== 'active' && listing.status !== 'sold')) {
    throw new ApiError(404, 'not_found');
  }
  const { count } = await tx.conversation.createMany({
    data: [{ listingId, buyerId, sellerId: listing.sellerId }],
    skipDuplicates: true,
  });
  // Nothing created means the same tap has arrived twice, and the other one was faster.
  const row = await existing();
  if (!row) throw new Error('the conversation is missing after it was created');
  return { conversation: await getConversation(tx, ctx, row.id), created: count === 1 };
}
