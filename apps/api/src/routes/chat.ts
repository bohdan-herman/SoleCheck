import {
  ListConversationsQuery,
  ListMessagesQuery,
  MarkReadInput,
  OpenConversationInput,
  ReportMessageInput,
  SendMessageInput,
  type UploadedImage,
} from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { createMiddleware } from 'hono/factory';
import type { AppEnv } from '../env.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import {
  getConversation,
  listConversations,
  openConversation,
  type ChatContext,
} from '../server/chat/conversations.ts';
import { announceMessage, announceRead } from '../server/chat/fanout.ts';
import { assertOwnUpload, saveChatImage } from '../server/chat/images.ts';
import { findSent, listMessages, sendMessage } from '../server/chat/messages.ts';
import { assertParticipant } from '../server/chat/participants.ts';
import { markRead } from '../server/chat/read.ts';
import { reportMessage } from '../server/chat/reports.ts';
import { withRequestContext, type Tx } from '../server/db/request-context.ts';
import { parseJsonBody, parseQuery, resourceId } from '../server/http/validate.ts';
import { mediaUrl } from '../server/media/keys.ts';
import { MAX_UPLOAD_BYTES, readChatImage } from '../server/media/upload.ts';
import { errorResponse } from '../server/security/errors.ts';
import { apiRateLimit, messageRateLimit, uploadRateLimit } from '../server/security/rate-limit.ts';

/** One transaction of the signed-in user. */
function asUser<T>(c: Context<AppEnv>, fn: (tx: Tx, ctx: ChatContext) => Promise<T>): Promise<T> {
  const auth = authOf(c);
  const ctx = { userId: auth.userId, publicApiUrl: c.get('config').PUBLIC_API_URL };
  return withRequestContext(c.get('services').prisma, actorOf(auth), (tx) => fn(tx, ctx));
}

/** The photo of a new message; a repeated request is about one already sent, however old. */
async function assertSendableImage(c: Context<AppEnv>, conversationId: string, input: SendMessageInput) {
  const { imageKey } = input;
  if (imageKey === undefined) return;
  const isRepeated = await asUser(c, async (tx, ctx) => {
    await assertParticipant(tx, ctx.userId, conversationId);
    return (await findSent(tx, ctx, conversationId, input)) !== null;
  });
  if (!isRepeated) await assertOwnUpload(c.env.MEDIA, imageKey, conversationId, authOf(c).userId);
}

const imageBodyLimit = bodyLimit({
  maxSize: MAX_UPLOAD_BYTES,
  onError: (c) => errorResponse(c, 413, 'payload_too_large'),
});

/** Who is uploading and where: before megabytes of a body are read. */
const participantOnly = createMiddleware<AppEnv, '/:conversationId/images'>(async (c, next) => {
  const id = resourceId(c.req.param('conversationId'));
  await asUser(c, (tx, { userId }) => assertParticipant(tx, userId, id));
  await next();
});

/** Conversations and their messages (api.yaml tag `chat`), only ever for the two participants. */
export const conversationRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  .get('/', apiRateLimit, requirePolicy('conversation.use'), async (c) => {
    const query = parseQuery(c, ListConversationsQuery);
    return c.json(await asUser(c, (tx, ctx) => listConversations(tx, ctx, query)));
  })
  .post('/', apiRateLimit, requirePolicy('conversation.create'), async (c) => {
    const { listingId } = await parseJsonBody(c, OpenConversationInput);
    const { conversation, created } = await asUser(c, (tx, ctx) => openConversation(tx, ctx, listingId));
    return c.json(conversation, created ? 201 : 200);
  })
  .get('/:conversationId', apiRateLimit, requirePolicy('conversation.use'), async (c) => {
    const id = resourceId(c.req.param('conversationId'));
    return c.json(await asUser(c, (tx, ctx) => getConversation(tx, ctx, id)));
  })
  .get('/:conversationId/messages', apiRateLimit, requirePolicy('conversation.use'), async (c) => {
    const id = resourceId(c.req.param('conversationId'));
    const query = parseQuery(c, ListMessagesQuery);
    return c.json(await asUser(c, (tx, ctx) => listMessages(tx, ctx, id, query)));
  })
  .post('/:conversationId/messages', messageRateLimit, requirePolicy('message.send'), async (c) => {
    const id = resourceId(c.req.param('conversationId'));
    const input = await parseJsonBody(c, SendMessageInput);
    await assertSendableImage(c, id, input);
    const { message, created, recipientId } = await asUser(c, (tx, ctx) => sendMessage(tx, ctx, id, input));
    const services = c.get('services');
    if (created) services.defer(announceMessage(services.delivery, message, recipientId));
    return c.json(message, created ? 201 : 200);
  })
  .post(
    '/:conversationId/images',
    uploadRateLimit,
    requirePolicy('conversation.use'),
    participantOnly,
    imageBodyLimit,
    async (c) => {
      const id = resourceId(c.req.param('conversationId'));
      const imageKey = await saveChatImage(c.env.MEDIA, id, authOf(c).userId, await readChatImage(c.req.raw));
      const uploaded: UploadedImage = {
        imageKey,
        imageUrl: mediaUrl(c.get('config').PUBLIC_API_URL, imageKey),
      };
      return c.json(uploaded, 201);
    },
  )
  .post('/:conversationId/read', apiRateLimit, requirePolicy('conversation.use'), async (c) => {
    const id = resourceId(c.req.param('conversationId'));
    const { lastMessageId } = await parseJsonBody(c, MarkReadInput);
    const { userId } = authOf(c);
    const { counterpartId, readAt } = await asUser(c, (tx) => markRead(tx, userId, id, lastMessageId));
    if (readAt !== null) {
      const services = c.get('services');
      const read = { conversationId: id, readerId: userId, counterpartId, lastMessageId, readAt };
      services.defer(announceRead(services.delivery, read));
    }
    return c.body(null, 204);
  });

/** `/messages/{id}/…`: what can be done with one message, wherever it is. */
export const messageRoutes = new Hono<AppEnv>()
  .use(requireAuth)
  .post('/:messageId/report', apiRateLimit, requirePolicy('conversation.use'), async (c) => {
    const id = resourceId(c.req.param('messageId'));
    const input = await parseJsonBody(c, ReportMessageInput);
    const { report, created } = await asUser(c, (tx, { userId }) => reportMessage(tx, userId, id, input));
    return c.json(report, created ? 201 : 200);
  });
