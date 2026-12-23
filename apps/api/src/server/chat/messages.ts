import type { ListMessagesQuery, Message, MessagePage, SendMessageInput } from '@solecheck/contracts';
import { z } from 'zod';
import type { Message as MessageRow } from '../../generated/prisma/client.ts';
import { decodeCursor, encodeCursor, queryFingerprint } from '../catalog/cursor.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';
import type { ChatContext } from './conversations.ts';
import { toMessage } from './message.ts';
import { assertParticipant, lockAsParticipant } from './participants.ts';

/** Ids are UUIDv7 given out under a lock (participants.ts), so their order is the order of the messages. */
const Position = z.object({ id: z.uuid() });

/** `GET /conversations/{id}/messages`: back in time from the newest, or forward from `after`. */
export async function listMessages(
  tx: Tx,
  { userId, publicApiUrl }: ChatContext,
  conversationId: string,
  query: ListMessagesQuery,
): Promise<MessagePage> {
  await assertParticipant(tx, userId, conversationId);
  const { after, cursor, limit } = query;
  const fingerprint = await queryFingerprint({ conversationId, after });
  const from = cursor === undefined ? after : decodeCursor(cursor, fingerprint, Position).id;
  const forward = after !== undefined;
  const rows = await tx.message.findMany({
    where: { conversationId, ...(from === undefined ? {} : { id: forward ? { gt: from } : { lt: from } }) },
    orderBy: { id: forward ? 'asc' : 'desc' },
    take: limit + 1,
  });
  const page = rows.slice(0, limit);
  const last = page.at(-1);
  return {
    items: page.map((row) => toMessage(row, userId, publicApiUrl)),
    nextCursor: last && rows.length > limit ? encodeCursor(fingerprint, { id: last.id }) : null,
  };
}

export type SentMessage = { message: Message; created: boolean; recipientId: string };

const Inserted = z.array(z.object({ id: z.uuid(), createdAt: z.date() })).max(1);

function invalid(path: string, message: string): ApiError {
  return new ApiError(400, 'validation_failed', undefined, { issues: [{ path, message }] });
}

/** What the sender has already sent under this id, if it is the same message; 400 if it is another one. */
export async function findSent(
  tx: Tx,
  { userId }: ChatContext,
  conversationId: string,
  input: SendMessageInput,
): Promise<MessageRow | null> {
  const { clientMessageId, body = null, imageKey = null } = input;
  const row = await tx.message.findUnique({
    where: { senderId_clientMessageId: { senderId: userId, clientMessageId } },
  });
  if (!row) return null;
  if (row.conversationId !== conversationId || row.body !== body || row.imageUrl !== imageKey) {
    throw invalid('clientMessageId', 'already used for another message');
  }
  return row;
}

/**
 * `POST /conversations/{id}/messages`, once per `clientMessageId`: a repeated
 * request, also one running at the same moment, gets the first message.
 */
export async function sendMessage(
  tx: Tx,
  ctx: ChatContext,
  conversationId: string,
  input: SendMessageInput,
): Promise<SentMessage> {
  const { userId, publicApiUrl } = ctx;
  const { clientMessageId, body = null, imageKey = null } = input;
  const recipientId = await lockAsParticipant(tx, userId, conversationId);
  const [inserted] = Inserted.parse(
    await tx.$queryRaw`
      with sent as (
        insert into public.messages (conversation_id, sender_id, body, image_url, client_message_id, created_at)
        values (${conversationId}::uuid, ${userId}::uuid, ${body}, ${imageKey}, ${clientMessageId}::uuid,
                clock_timestamp())
        on conflict do nothing
        returning id, created_at
      ), touched as (
        update public.conversations c set last_message_at = sent.created_at
        from sent where c.id = ${conversationId}::uuid
      )
      select id, created_at as "createdAt" from sent`,
  );
  if (!inserted) {
    const first = await findSent(tx, ctx, conversationId, input);
    if (!first) throw invalid('imageKey', 'already used for another message');
    return { message: toMessage(first, userId, publicApiUrl), created: false, recipientId };
  }
  const row: MessageRow = {
    ...inserted,
    conversationId,
    senderId: userId,
    clientMessageId,
    body,
    imageUrl: imageKey,
    readAt: null,
    reported: false,
    hiddenAt: null,
  };
  return { message: toMessage(row, userId, publicApiUrl), created: true, recipientId };
}
