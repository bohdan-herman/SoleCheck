import {
  ListConversationsQuery,
  ListMessagesQuery,
  MarkReadInput,
  OpenConversationInput,
  SendMessageInput,
} from '@solecheck/contracts';
import { Hono, type Context } from 'hono';
import type { AppEnv } from '../env.ts';
import { actorOf, authOf, requireAuth } from '../server/auth/context.ts';
import { requirePolicy } from '../server/auth/policies.ts';
import {
  getConversation,
  listConversations,
  openConversation,
  type ChatContext,
} from '../server/chat/conversations.ts';
import { listMessages, sendMessage } from '../server/chat/messages.ts';
import { markRead } from '../server/chat/read.ts';
import { withRequestContext, type Tx } from '../server/db/request-context.ts';
import { parseJsonBody, parseQuery, resourceId } from '../server/http/validate.ts';
import { ApiError } from '../server/security/errors.ts';
import { apiRateLimit, messageRateLimit } from '../server/security/rate-limit.ts';

/** One transaction of the signed-in user. */
function asUser<T>(c: Context<AppEnv>, fn: (tx: Tx, ctx: ChatContext) => Promise<T>): Promise<T> {
  const auth = authOf(c);
  const ctx = { userId: auth.userId, publicApiUrl: c.get('config').PUBLIC_API_URL };
  return withRequestContext(c.get('services').prisma, actorOf(auth), (tx) => fn(tx, ctx));
}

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
    // Photos cannot be uploaded yet (M4.2), so no key can be a real one.
    if (input.imageKey !== undefined) throw new ApiError(400, 'validation_failed');
    const { message, created } = await asUser(c, (tx, ctx) => sendMessage(tx, ctx, id, input));
    return c.json(message, created ? 201 : 200);
  })
  .post('/:conversationId/read', apiRateLimit, requirePolicy('conversation.use'), async (c) => {
    const id = resourceId(c.req.param('conversationId'));
    const { lastMessageId } = await parseJsonBody(c, MarkReadInput);
    await asUser(c, (tx, ctx) => markRead(tx, ctx.userId, id, lastMessageId));
    return c.body(null, 204);
  });
