import { z } from 'zod';
import type { Tx } from '../db/request-context.ts';

/** An admin sees this many messages before and after a reported one, and no others (D2-13, § 11.2). */
export const REPORT_CONTEXT = 5;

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
