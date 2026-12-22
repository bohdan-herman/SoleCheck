import { SearchListingsQuery } from '@solecheck/contracts';
import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import type { Prisma } from '../../generated/prisma/client.ts';
import { ownerPrisma } from '../../test/db.ts';
import type { Tx } from '../db/request-context.ts';
import { encodeCursor } from './cursor.ts';
import { buildListingSearch } from './search-listings.ts';

/**
 * plan.md M2.3: on 10 000 listings no catalogue query reads the whole table.
 * 3 000 of them are active, the target of architecture.md § 13.1. Everything
 * happens in one transaction that is rolled back.
 */
const owner = ownerPrisma();
afterAll(() => owner.$disconnect());

type Plan = {
  'Node Type': string;
  'Relation Name'?: string | undefined;
  'Index Name'?: string | undefined;
  Plans?: Plan[] | undefined;
};
const PlanNode: z.ZodType<Plan> = z.lazy(() =>
  z.object({
    'Node Type': z.string(),
    'Relation Name': z.string().optional(),
    'Index Name': z.string().optional(),
    Plans: z.array(PlanNode).optional(),
  }),
);
const Explained = z.tuple([z.object({ 'QUERY PLAN': z.tuple([z.object({ Plan: PlanNode })]) })]);

const flatten = (node: Plan): Plan[] => [node, ...(node.Plans ?? []).flatMap(flatten)];

async function explain(tx: Tx, statement: Prisma.Sql): Promise<Plan[]> {
  const rows = await tx.$queryRaw`explain (format json) ${statement}`;
  return flatten(Explained.parse(rows)[0]['QUERY PLAN'][0].Plan);
}

async function insertListings(tx: Tx): Promise<void> {
  // Status guards, foreign keys and photos do not matter to the planner.
  await tx.$executeRaw`set local session_replication_role = replica`;
  await tx.$executeRaw`
    insert into public.listings (id, product_id, seller_id, size_eu, condition, price_czk, status, published_at,
                                 current_ai_check_id, ai_condition_score, sold_order_id)
    select gen_random_uuid(), p.ids[1 + n % array_length(p.ids, 1)], gen_random_uuid(), 36 + (n % 24) * 0.5,
           (array['new', 'used']::public.listing_condition[])[1 + n % 2], 500 + (n * 7919) % 20000,
           (case when n % 10 < 3 then 'active' when n % 10 < 6 then 'sold' else 'withdrawn' end)::public.listing_status,
           now() - n * interval '7 minutes', gen_random_uuid(), 1 + n % 10,
           case when n % 10 between 3 and 5 then gen_random_uuid() end
    from generate_series(1, 10000) n, (select array_agg(id) as ids from public.products) p`;
  await tx.$executeRaw`analyze public.listings`;
  await tx.$executeRaw`analyze public.products`;
}

const ROLLBACK = new Error('rollback');

const afterFirst = { key: '2026-01-01T10:00:00.000000Z', id: crypto.randomUUID() };
const CASES: [string, Record<string, unknown>, unknown?][] = [
  ['no filter', {}],
  ['next page', {}, afterFirst],
  ['price_asc', { sort: 'price_asc' }],
  ['price_desc, next page', { sort: 'price_desc' }, { key: 5_000, id: afterFirst.id }],
  ['ai_desc', { sort: 'ai_desc' }],
  ['search text', { q: 'dunk panda' }],
  ['brand and EU size', { brand: ['Nike'], sizeEu: ['43'] }],
  ['US size', { size: ['9', '9.5'], sizeSystem: 'US' }],
  ['price, condition and score', { priceMin: '1000', priceMax: '5000', condition: 'new', minAiScore: '8' }],
  ['one model', { productId: [crypto.randomUUID()] }],
];

describe('query plans of GET /listings on 10 000 rows', () => {
  it('never scans the whole table', async () => {
    const plans = new Map<string, { page: Plan[]; total: Plan[] }>();
    await owner
      .$transaction(
        async (tx) => {
          await insertListings(tx);
          await tx.$executeRaw`set local role solecheck_app`;
          for (const [name, input, position] of CASES) {
            const cursor = position === undefined ? {} : { cursor: encodeCursor('test', position) };
            const search = await buildListingSearch(
              tx,
              SearchListingsQuery.parse({ ...input, ...cursor }),
              'test',
            );
            plans.set(name, { page: await explain(tx, search.page), total: await explain(tx, search.total) });
          }
          throw ROLLBACK;
        },
        { timeout: 60_000 },
      )
      .catch((error: unknown) => {
        if (error !== ROLLBACK) throw error;
      });

    expect(plans.size).toBe(CASES.length);
    for (const [name, { page, total }] of plans) {
      for (const node of [...page, ...total]) {
        const scansAll = node['Node Type'] === 'Seq Scan' && node['Relation Name'] === 'listings';
        expect(scansAll, `${name}: ${JSON.stringify(node)}`).toBe(false);
      }
    }
    const indexes = (name: string) => plans.get(name)?.page.map((node) => node['Index Name']);
    expect(indexes('no filter')).toContain('listings_active_newest_idx');
    expect(indexes('next page')).toContain('listings_active_newest_idx');
    expect(indexes('price_asc')).toContain('listings_active_price_idx');
    expect(indexes('price_desc, next page')).toContain('listings_active_price_idx');
  });
});
