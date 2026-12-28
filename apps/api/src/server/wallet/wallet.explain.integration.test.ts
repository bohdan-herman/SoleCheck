import { afterAll, expect, it } from 'vitest';
import { ownerPrisma } from '../../test/db.ts';
import { explain, type Plan } from '../../test/explain.ts';
import type { Tx } from '../db/request-context.ts';
import { buildPayoutKeys } from '../admin/payouts.ts';
import { buildOwnPayoutKeys } from './payouts.ts';
import { buildMovements } from './read.ts';

/**
 * plan.md M6.3–M6.5: the lists of the wallet as solecheck_app under RLS
 * (docs/perf/m2.md), on 20 000 rows of each kind. Everything is rolled back.
 */
const owner = ownerPrisma();
afterAll(() => owner.$disconnect());

const ME = crypto.randomUUID();
const ROLLBACK = new Error('rollback');

/** 200 sellers with 100 movements each; I am one of them. */
async function insertMovements(tx: Tx): Promise<void> {
  await tx.$executeRaw`
    create temporary table sellers on commit drop as
    select n, case when n = 1 then ${ME}::uuid else gen_random_uuid() end as id, gen_random_uuid() as account_id
    from generate_series(1, 200) n`;
  await tx.$executeRaw`
    insert into public.ledger_accounts (id, kind, owner_id) select account_id, 'seller_available', id from sellers`;
  await tx.$executeRaw`
    create temporary table movements on commit drop as
    select gen_random_uuid() as id, s.account_id, now() - m * interval '1 hour' as at
    from sellers s cross join generate_series(1, 100) m`;
  await tx.$executeRaw`
    insert into public.ledger_transactions (id, kind, idempotency_key, created_at)
    select id, 'sale_released', 'explain:' || id, at from movements`;
  await tx.$executeRaw`
    insert into public.ledger_entries (transaction_id, account_id, amount_czk, created_at)
    select id, account_id, 100, at from movements`;
  await tx.$executeRaw`analyze public.ledger_accounts, public.ledger_transactions, public.ledger_entries`;
}

/** The same sellers with 100 payouts each; every fiftieth of all is open. */
async function insertPayouts(tx: Tx): Promise<void> {
  await tx.$executeRaw`
    insert into public.payout_requests (user_id, amount_czk, status, iban_snapshot_encrypted, iban_last4,
      account_holder, idempotency_key, created_at, decided_by, decided_at, paid_at, reject_reason)
    select case when m = 1 and s.n % 2 = 0 then gen_random_uuid() else s.id end, 500, d.status::public.payout_status,
           'v1:test:test', '5399', 'Test', gen_random_uuid()::text, now() - (m * 200 + s.n) * interval '1 minute',
           case when d.status <> 'requested' then s.id end, case when d.status <> 'requested' then now() end,
           case when d.status = 'paid' then now() end, case when d.status = 'rejected' then 'Test' end
    from sellers s cross join generate_series(1, 100) m cross join lateral (
      select case when m = 1 and s.n % 2 = 0 then 'requested' when m % 10 = 0 then 'rejected' else 'paid' end as status) d`;
  await tx.$executeRaw`analyze public.payout_requests`;
}

it('reads the lists of a wallet from indexes', async () => {
  const plans = new Map<string, Plan[]>();
  const at = {
    key: new Date(Date.now() - 2 * 86_400_000).toISOString().replace('Z', '000Z'),
    id: crypto.randomUUID(),
  };
  await owner
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`set local session_replication_role = replica`;
        await insertMovements(tx);
        await insertPayouts(tx);
        await tx.$executeRaw`set local role solecheck_app`;
        await tx.$executeRaw`select set_config('app.user_id', ${ME}, true), set_config('app.role', 'customer', true)`;
        plans.set('movements', await explain(tx, buildMovements(ME, null, 20)));
        plans.set('more movements', await explain(tx, buildMovements(ME, at, 20)));
        plans.set('payouts', await explain(tx, buildOwnPayoutKeys(ME, null, 20)));
        plans.set('more payouts', await explain(tx, buildOwnPayoutKeys(ME, at, 20)));
        await tx.$executeRaw`select set_config('app.role', 'admin', true)`;
        const page = { limit: 20 };
        plans.set('to approve', await explain(tx, buildPayoutKeys({ ...page, status: ['requested'] }, null)));
        plans.set(
          'more to approve',
          await explain(tx, buildPayoutKeys({ ...page, status: ['requested'] }, at)),
        );
        plans.set('paid', await explain(tx, buildPayoutKeys({ ...page, status: ['paid'] }, at)));
        plans.set('rejected', await explain(tx, buildPayoutKeys({ ...page, status: ['rejected'] }, null)));
        throw ROLLBACK;
      },
      { timeout: 60_000 },
    )
    .catch((error: unknown) => {
      if (error !== ROLLBACK) throw error;
    });

  const nodes = (name: string) => plans.get(name) ?? [];
  const indexesOf = (name: string) => nodes(name).flatMap((node) => node['Index Name'] ?? []);
  // Somebody's own movements are found by their accounts, never by going through everybody's.
  for (const name of ['movements', 'more movements']) {
    expect(indexesOf(name), name).toContain('ledger_entries_account_id_created_at_id_idx');
    expect(
      nodes(name).filter((node) => node['Node Type'] === 'Seq Scan'),
      name,
    ).toEqual([]);
  }
  for (const name of ['payouts', 'more payouts']) {
    expect(indexesOf(name), name).toEqual(['payout_requests_user_id_created_at_id_idx']);
  }
  const QUEUES = {
    'to approve': 'payout_requests_open_idx',
    'more to approve': 'payout_requests_open_idx',
    paid: 'payout_requests_closed_idx',
    rejected: 'payout_requests_closed_idx',
  };
  for (const [name, index] of Object.entries(QUEUES)) {
    expect(indexesOf(name), name).toEqual([index]);
    expect(
      nodes(name).map((node) => node['Node Type']),
      name,
    ).not.toContain('Sort');
  }
});
