import { REPORT_CONTEXT } from '@solecheck/contracts';
import { z } from 'zod';
import { Prisma, type Message as MessageRow } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';

/**
 * Whether a message is a reported one or stands within REPORT_CONTEXT of one.
 * RLS lets an admin read the whole of a reported conversation; this is what
 * narrows it.
 */
export async function isInReportContext(tx: Tx, conversationId: string, messageId: string): Promise<boolean> {
  const rows = await tx.$queryRaw`
    select exists (
      select 1 from public.messages r
      where r.conversation_id = ${conversationId}::uuid and r.reported
        and (select count(*) from public.messages b
             where b.conversation_id = r.conversation_id
               and b.id > least(r.id, ${messageId}::uuid) and b.id < greatest(r.id, ${messageId}::uuid)
            ) < ${REPORT_CONTEXT}
    ) as visible`;
  return z.tuple([z.object({ visible: z.boolean() })]).parse(rows)[0].visible;
}

const Neighbour = z.object({ reportedId: z.uuid(), id: z.uuid() });

/** Up to REPORT_CONTEXT messages on each side of every reported one, of the same conversation. */
export function buildReportContext(messageIds: readonly string[]): Prisma.Sql {
  return Prisma.sql`
    select r.id as "reportedId", n.id
    from public.messages r cross join lateral (
      (select b.id from public.messages b
       where b.conversation_id = r.conversation_id and b.id < r.id order by b.id desc limit ${REPORT_CONTEXT})
      union all
      (select a.id from public.messages a
       where a.conversation_id = r.conversation_id and a.id > r.id order by a.id limit ${REPORT_CONTEXT})
    ) n
    where r.id = any(${messageIds}::uuid[])`;
}

/** The same by the id of the reported message, each in the order it was written. */
export async function reportContextOf(
  tx: Tx,
  messageIds: readonly string[],
): Promise<ReadonlyMap<string, MessageRow[]>> {
  const neighbours = z.array(Neighbour).parse(await tx.$queryRaw(buildReportContext(messageIds)));
  const rows = await tx.message.findMany({
    where: { id: { in: neighbours.map(({ id }) => id) } },
    orderBy: { id: 'asc' },
  });
  return new Map(
    messageIds.map((reportedId) => {
      const ids = new Set(neighbours.filter((item) => item.reportedId === reportedId).map(({ id }) => id));
      return [reportedId, rows.filter(({ id }) => ids.has(id))];
    }),
  );
}
