import type { Message } from '@solecheck/contracts';
import type { Message as MessageRow } from '../../generated/prisma/client.ts';
import { mediaUrl } from '../media/keys.ts';

/**
 * A row as `viewerId` may see it. The only way a message leaves the server:
 * REST, WebSocket events and the admin's reports all go through here, so a
 * hidden text or photo cannot slip out, nor the fact that somebody has
 * reported it (only the recipient can have, and only they are told).
 */
export function toMessage(row: MessageRow, viewerId: string, publicApiUrl: string): Message {
  const isHidden = row.hiddenAt !== null;
  return {
    id: row.id,
    conversationId: row.conversationId,
    senderId: row.senderId,
    clientMessageId: row.clientMessageId,
    body: isHidden ? null : row.body,
    imageUrl: isHidden || row.imageUrl === null ? null : mediaUrl(publicApiUrl, row.imageUrl),
    readAt: row.readAt?.toISOString() ?? null,
    isHidden,
    reportedByMe: row.reported && row.senderId !== viewerId,
    createdAt: row.createdAt.toISOString(),
  };
}
