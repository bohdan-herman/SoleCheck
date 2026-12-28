import { afterAll, expect, it } from 'vitest';
import { ownerPrisma } from '../../test/db.ts';
import { explain, type Plan } from '../../test/explain.ts';
import { buildUserKeys } from './users.ts';

/**
 * plan.md M7.1: the search of an administrator as solecheck_app under RLS
 * (docs/perf/m2.md) with 20 000 more people. Everything is rolled back.
 */
const owner = ownerPrisma();
afterAll(() => owner.$disconnect());

const ROLLBACK = new Error('rollback');

it('walks an index from the newest account and sorts nothing', async () => {
  const plans = new Map<string, Plan[]>();
  const at = { key: new Date().toISOString().replace('Z', '000Z'), id: crypto.randomUUID() };
  await owner
    .$transaction(
      async (tx) => {
        await tx.$executeRaw`
          insert into public.users (email, name, terms_accepted_at, terms_version, created_at)
          select 'explain-' || gen_random_uuid() || '@example.test', 'Jana Testovací', now(), 'draft-1',
                 now() - n * interval '1 minute' from generate_series(1, 20000) n`;
        await tx.$executeRaw`analyze public.users`;
        await tx.$executeRaw`set local role solecheck_app`;
        await tx.$executeRaw`
          select set_config('app.user_id', ${crypto.randomUUID()}, true), set_config('app.role', 'admin', true)`;
        const search = { q: 'jana', role: undefined, limit: 20 };
        plans.set('search', await explain(tx, buildUserKeys(search, null)));
        plans.set('next page', await explain(tx, buildUserKeys(search, at)));
        plans.set(
          'admins',
          await explain(tx, buildUserKeys({ ...search, q: undefined, role: 'admin' }, null)),
        );
        throw ROLLBACK;
      },
      { maxWait: 10_000, timeout: 60_000 },
    )
    .catch((error: unknown) => {
      if (error !== ROLLBACK) throw error;
    });
  const indexes = (name: string) => plans.get(name)?.flatMap((node) => node['Index Name'] ?? []);
  expect(indexes('search')).toEqual(['users_newest_idx']);
  expect(indexes('next page')).toEqual(['users_newest_idx']);
  expect(indexes('admins')).toEqual(['users_admins_idx']);
  const nodes = [...plans.values()].flat().map((node) => node['Node Type']);
  expect(nodes).not.toContain('Seq Scan');
  expect(nodes).not.toContain('Sort');
});
