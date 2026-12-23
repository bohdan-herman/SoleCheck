import { afterAll, describe, expect, it } from 'vitest';
import { buildReportKeys } from '../admin/reports.ts';
import { ownerPrisma } from '../../test/db.ts';
import { explain, type Plan } from '../../test/explain.ts';
import { buildUnreadConversations } from '../notify/badges.ts';
import type { Tx } from '../db/request-context.ts';
import { buildConversationKeys, buildConversationRows } from './conversations.ts';
import { buildReportContext } from './report-context.ts';

/**
 * plan.md M4.1: under RLS an index condition needs a LEAKPROOF operator
 * (docs/perf/m2.md), so the plans of the chat are looked at as solecheck_app
 * on 5 000 conversations and 50 000 messages. Everything is rolled back.
 */
const owner = ownerPrisma();
afterAll(() => owner.$disconnect());

const ME = crypto.randomUUID();

async function insertChats(tx: Tx): Promise<string[]> {
  await tx.$executeRaw`set local session_replication_role = replica`;
  // Every tenth is mine, by turns as the buyer and as the seller.
  await tx.$executeRaw`
    insert into public.conversations (listing_id, buyer_id, seller_id, last_message_at)
    select gen_random_uuid(),
           case when n % 20 = 0 then ${ME}::uuid else gen_random_uuid() end,
           case when n % 20 = 10 then ${ME}::uuid else gen_random_uuid() end,
           now() - n * interval '3 minutes'
    from generate_series(1, 5000) n`;
  await tx.$executeRaw`
    insert into public.messages (conversation_id, sender_id, body, client_message_id, read_at)
    select c.id, case when n % 2 = 0 then c.buyer_id else c.seller_id end, 'text', gen_random_uuid(),
           case when n < 9 then now() end
    from public.conversations c, generate_series(1, 10) n`;
  await tx.$executeRaw`analyze public.conversations`;
  await tx.$executeRaw`analyze public.messages`;
  // One message in ten was reported once; two of the reports still wait.
  await tx.$executeRaw`
    insert into public.message_reports (message_id, reporter_id, reason, status, created_at)
    select m.id, gen_random_uuid(), 'spam',
           (case when m.n <= 2 then 'open' else 'resolved' end)::public.report_status,
           now() - m.n * interval '1 minute'
    from (select id, row_number() over () as n from public.messages limit 5000) m`;
  await tx.$executeRaw`analyze public.message_reports`;
  const mine = await tx.conversation.findMany({ where: { buyerId: ME }, select: { id: true }, take: 20 });
  return mine.map(({ id }) => id);
}

const ROLLBACK = new Error('rollback');

describe('query plans of the chat', () => {
  it('never scans all conversations or messages', async () => {
    const plans = new Map<string, Plan[]>();
    await owner
      .$transaction(
        async (tx) => {
          const page = await insertChats(tx);
          await tx.$executeRaw`set local role solecheck_app`;
          await tx.$executeRaw`select set_config('app.user_id', ${ME}, true), set_config('app.role', 'customer', true)`;
          const at = { key: '2026-01-01T10:00:00.000000Z', id: crypto.randomUUID() };
          plans.set('first page', await explain(tx, buildConversationKeys(ME, null, 21)));
          plans.set('next page', await explain(tx, buildConversationKeys(ME, at, 21)));
          plans.set('rows', await explain(tx, buildConversationRows(ME, page)));
          plans.set('badge', await explain(tx, buildUnreadConversations(ME)));
          // Every admin query goes through app.is_reported_conversation as well.
          await tx.$executeRaw`select set_config('app.role', 'admin', true)`;
          plans.set('report context', await explain(tx, buildReportContext([at.id, crypto.randomUUID()])));
          plans.set(
            'open reports',
            await explain(tx, buildReportKeys({ status: ['open'], limit: 20 }, ME, null)),
          );
          const closed = { status: ['resolved' as const, 'message_hidden' as const], limit: 20 };
          plans.set('closed reports', await explain(tx, buildReportKeys(closed, ME, null)));
          plans.set('more closed reports', await explain(tx, buildReportKeys(closed, ME, at)));
          throw ROLLBACK;
        },
        { timeout: 60_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });

    expect(plans.size).toBe(8);
    for (const [name, nodes] of plans) {
      for (const node of nodes)
        expect(node['Node Type'], `${name}: ${JSON.stringify(node)}`).not.toBe('Seq Scan');
    }
    const indexes = (name: string) => plans.get(name)?.map((node) => node['Index Name']);
    for (const name of ['first page', 'next page']) {
      expect(indexes(name)).toContain('conversations_buyer_id_last_message_at_idx');
      expect(indexes(name)).toContain('conversations_seller_id_last_message_at_idx');
    }
    expect(indexes('badge')).toContain('messages_unread_idx');
    expect(indexes('rows')).toContain('messages_conversation_id_id_idx');
    expect(indexes('rows')).toContain('messages_unread_idx');
    expect(indexes('open reports')).toContain('message_reports_open_idx');
    expect(indexes('closed reports')).toContain('message_reports_closed_idx');
    expect(indexes('more closed reports')).toContain('message_reports_closed_idx');
    expect(indexes('report context')).toContain('messages_conversation_id_id_idx');
  });
});
