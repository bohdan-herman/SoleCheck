import type { AppPrismaClient } from '../db/client.ts';
import { withRequestContext, type RequestActor } from '../db/request-context.ts';
import type { MediaKey } from '../media/keys.ts';
import { isOwnUpload } from './images.ts';
import { isInReportContext } from './report-context.ts';

type Deps = { prisma: AppPrismaClient; bucket: R2Bucket };

/**
 * Who may see a photo from a chat: the two participants, and an admin when it
 * belongs to what a report shows. A hidden one nobody; one that has not been
 * sent yet, only whoever has uploaded it.
 */
export async function chatImageVisibility(
  { prisma, bucket }: Deps,
  actor: RequestActor,
  { key, ownerId: conversationId }: MediaKey,
): Promise<'private' | 'none'> {
  if (actor.kind !== 'user') return 'none';
  const { userId, role } = actor;
  const access = await withRequestContext(prisma, actor, async (tx) => {
    const conversation = await tx.conversation.findUnique({
      where: { id: conversationId },
      select: { buyerId: true, sellerId: true },
    });
    if (!conversation) return 'none';
    const isParticipant = conversation.buyerId === userId || conversation.sellerId === userId;
    const message = await tx.message.findFirst({
      where: { imageUrl: key, conversationId },
      select: { id: true, hiddenAt: true },
    });
    if (!message) return isParticipant ? 'unsent' : 'none';
    if (message.hiddenAt !== null) return 'none';
    if (isParticipant) return 'private';
    return role === 'admin' && (await isInReportContext(tx, conversationId, message.id)) ? 'private' : 'none';
  });
  if (access !== 'unsent') return access;
  return (await isOwnUpload(bucket, key, userId)) ? 'private' : 'none';
}
