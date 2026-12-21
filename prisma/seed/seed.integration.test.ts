import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { assertDevSeedAllowed, DEV_USERS, DevSeedRefused, seedDev } from './dev.seed.ts';
import { SEED_PRODUCTS } from './products.data.ts';
import { seedProducts } from './products.seed.ts';

/** plan.md M0.6 against the local Docker Postgres as the owner (DATABASE_URL). */
describe('seeds', () => {
  const client = new pg.Client({ connectionString: process.env.DATABASE_URL });

  beforeAll(() => client.connect());
  afterAll(() => client.end());

  /** Reads as system work: the owner is held to RLS too (FORCE). */
  async function systemQuery<Row extends pg.QueryResultRow>(
    sql: string,
    params: unknown[] = [],
  ): Promise<Row[]> {
    await client.query('begin');
    try {
      await client.query("select set_config('app.actor', 'system', true)");
      return (await client.query<Row>(sql, params)).rows;
    } finally {
      await client.query('commit');
    }
  }

  const DEV_LISTING = 'd0000000-0000-7000-8000-00000000b%';

  async function counts() {
    const [row] = await systemQuery(
      `select (select count(*) from public.products where sku = any($1)) as products,
              (select count(*) from public.users where id = any($2::uuid[])) as users,
              (select count(*) from public.listings where id::text like $3) as listings,
              (select count(*) from public.listing_photos where listing_id::text like $3) as photos,
              (select count(*) from public.ai_checks where listing_id::text like $3) as checks`,
      [SEED_PRODUCTS.map((p) => p.sku), DEV_USERS.map((u) => u.id), DEV_LISTING],
    );
    return row;
  }

  it('is idempotent: a second run upserts by SKU and creates nothing new', async () => {
    await seedProducts(client);
    await seedDev(client, 'development');
    const first = await counts();
    expect(first).toEqual({
      products: String(SEED_PRODUCTS.length),
      users: '4',
      listings: '20',
      photos: '120',
      checks: '20',
    });

    expect(await seedProducts(client)).toBe(SEED_PRODUCTS.length);
    expect(await seedDev(client, 'development')).toBe(0);
    expect(await counts()).toEqual(first);
  });

  it('publishes the dev listings as active with their current check', async () => {
    const rows = await systemQuery<{ status: string; checked: boolean }>(
      `select status, current_ai_check_id is not null as checked from public.listings
       where id::text like $1`,
      [DEV_LISTING],
    );
    expect(rows.every((r) => r.status === 'active' && r.checked)).toBe(true);
  });

  it('refuses the dev seed in production before touching the database', async () => {
    expect(() => {
      assertDevSeedAllowed('production');
    }).toThrow(DevSeedRefused);
    await expect(seedDev(client, 'production')).rejects.toThrow(DevSeedRefused);
  });

  it('uses only fictional addresses', () => {
    for (const u of DEV_USERS) expect(u.email).toMatch(/@example\.test$/);
  });
});
