import type { MessageReport, ReportMessageInput } from '@solecheck/contracts';
import type { MessageReport as ReportRow } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';

/** Without who has reported and who has decided: neither concerns the other one. */
export function toReport(row: ReportRow): MessageReport {
  return {
    id: row.id,
    messageId: row.messageId,
    reason: row.reason,
    note: row.note,
    status: row.status,
    createdAt: row.createdAt.toISOString(),
    resolvedAt: row.resolvedAt?.toISOString() ?? null,
  };
}

/**
 * `POST /messages/{id}/report`: only by the recipient, once. A repeated report
 * returns the first one as it is; the sender is told nothing (D2-13).
 */
export async function reportMessage(
  tx: Tx,
  userId: string,
  messageId: string,
  { reason, note = null }: ReportMessageInput,
): Promise<{ report: MessageReport; created: boolean }> {
  const message = await tx.message.findFirst({
    where: { id: messageId, conversation: { OR: [{ buyerId: userId }, { sellerId: userId }] } },
    select: { senderId: true },
  });
  if (!message) throw new ApiError(404, 'not_found');
  if (message.senderId === userId) throw new ApiError(422, 'own_message');
  const { count } = await tx.messageReport.createMany({
    data: [{ messageId, reporterId: userId, reason, note }],
    skipDuplicates: true,
  });
  if (count > 0) await tx.message.update({ where: { id: messageId }, data: { reported: true } });
  const row = await tx.messageReport.findUniqueOrThrow({
    where: { messageId_reporterId: { messageId, reporterId: userId } },
  });
  return { report: toReport(row), created: count > 0 };
}
