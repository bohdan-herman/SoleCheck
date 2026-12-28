import { afterAll, expect, it } from 'vitest';
import { ownerPrisma } from '../../test/db.ts';
import { explain, type Plan } from '../../test/explain.ts';
import type { Tx } from '../db/request-context.ts';
import { buildOrderKeys, SCOPES } from './orders.ts';

/**
 * plan.md M5.6: the lists of orders are looked at as solecheck_app under RLS
 * (docs/perf/m2.md) on 20 000 orders. Everything is rolled back.
 */
const owner = ownerPrisma();
afterAll(() => owner.$disconnect());

const ME = crypto.randomUUID();
const ROLLBACK = new Error('rollback');

async function insertOrders(tx: Tx): Promise<void> {
  await tx.$executeRaw`set local session_replication_role = replica`;
  // Every hundredth is mine, by turns as the buyer and as the seller; most of the others are done.
  await tx.$executeRaw`
    insert into public.orders (buyer_id, seller_id, payment_id, items_czk, shipping_czk, total_czk, shipping_method,
      shipping_address, recipient_name, recipient_phone, recipient_email, status, payment_status, paid_at, created_at,
      shipped_at, delivered_at, funds_released_at)
    select case when n % 200 = 0 then ${ME}::uuid else gen_random_uuid() end,
           case when n % 200 = 100 then ${ME}::uuid else gen_random_uuid() end,
           gen_random_uuid(), 2500, 100, 2600, 'ppl', 'Test', 'Test', '+420777000000', 'test@example.test',
           s.status::public.order_status, s.payment::public.payment_status,
           case when s.payment <> 'pending' then now() end, now() - n * interval '3 minutes',
           case when s.status in ('shipped', 'delivered') then now() - n * interval '2 minutes' end,
           case when s.status = 'delivered' then now() end, case when s.status = 'delivered' then now() end
    from generate_series(1, 20000) n cross join lateral (
      select case when n % 50 = 0 then 'new' when n % 50 = 1 then 'shipped' when n % 5 = 2 then 'cancelled'
                  else 'delivered' end as status,
             case when n % 50 = 2 then 'refunded' when n % 5 = 2 then 'pending' else 'paid' end as payment) s`;
  await tx.$executeRaw`analyze public.orders`;
}

it('reads a page of orders from an index, in the order it is shown', async () => {
  const plans = new Map<string, Plan[]>();
  // In the middle of what is there: nothing is cheaper to find than nothing.
  const weeksAgo = new Date(Date.now() - 20 * 86_400_000).toISOString().replace('Z', '000Z');
  const at = { key: weeksAgo, id: crypto.randomUUID() };
  await owner
    .$transaction(
      async (tx) => {
        await insertOrders(tx);
        await tx.$executeRaw`set local role solecheck_app`;
        await tx.$executeRaw`select set_config('app.user_id', ${ME}, true), set_config('app.role', 'customer', true)`;
        const mine = (role: 'buyer' | 'seller') => ({ scope: [SCOPES[role](ME)] });
        plans.set('purchases', await explain(tx, buildOrderKeys(mine('buyer'), null, 20)));
        plans.set(
          'more purchases',
          await explain(tx, buildOrderKeys({ ...mine('buyer'), status: ['new', 'shipped'] }, at, 20)),
        );
        plans.set(
          'sales to ship',
          await explain(tx, buildOrderKeys({ ...mine('seller'), status: ['new'] }, null, 20)),
        );
        await tx.$executeRaw`select set_config('app.role', 'admin', true)`;
        const all = { scope: [] };
        plans.set('everything', await explain(tx, buildOrderKeys(all, at, 20)));
        plans.set('paid', await explain(tx, buildOrderKeys({ ...all, paymentStatus: 'paid' }, null, 20)));
        plans.set(
          'to ship',
          await explain(tx, buildOrderKeys({ ...all, paymentStatus: 'paid', status: ['new'] }, at, 20)),
        );
        plans.set(
          'refunded',
          await explain(tx, buildOrderKeys({ ...all, paymentStatus: 'refunded' }, null, 20)),
        );
        throw ROLLBACK;
      },
      { timeout: 60_000 },
    )
    .catch((error: unknown) => {
      if (error !== ROLLBACK) throw error;
    });

  const nodes = (name: string) => plans.get(name) ?? [];
  const INDEXES = {
    purchases: 'orders_buyer_id_created_at_id_idx',
    'more purchases': 'orders_buyer_id_created_at_id_idx',
    'sales to ship': 'orders_seller_id_created_at_id_idx',
    everything: 'orders_created_at_id_idx',
    paid: 'orders_created_at_id_idx',
    'to ship': 'orders_open_idx',
    refunded: 'orders_refunded_idx',
  };
  expect([...plans.keys()]).toEqual(Object.keys(INDEXES));
  for (const [name, index] of Object.entries(INDEXES)) {
    expect(
      nodes(name).flatMap((node) => node['Index Name'] ?? []),
      name,
    ).toEqual([index]);
    // A person's own orders are few enough to be sorted; those of everybody have to be sorted already.
    const types = nodes(name).map((node) => node['Node Type']);
    if (!name.includes('purchases') && !name.includes('sales')) expect(types, name).not.toContain('Sort');
  }
});
