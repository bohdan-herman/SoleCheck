import type pg from 'pg';
import { inSystemTransaction } from './db.ts';
import { SEED_PRODUCTS } from './products.data.ts';

/**
 * Development data for local and preview only (plan.md M0.6): three fictional
 * customers and one admin on the reserved `example.test` domain, and 20
 * active listings with placeholder photo keys and completed AI checks.
 *
 * Fixed ids make it idempotent: users are upserted, listings that already
 * exist are left alone. Sign-in for these users arrives with M1.
 */
export class DevSeedRefused extends Error {
  override readonly name = 'DevSeedRefused';
}

const LISTINGS = 20;
const ANGLES = ['side', 'toe', 'heel', 'sole', 'label', 'box'] as const;
/** Photo keys point at no object yet; sha256 of the placeholder content is not checked by anything. */
const PLACEHOLDER_SHA256 = '0'.repeat(64);

export const DEV_USERS = [
  {
    id: 'd0000000-0000-7000-8000-00000000a001',
    email: 'jana.novakova@example.test',
    name: 'Jana Nováková',
    role: 'customer',
  },
  {
    id: 'd0000000-0000-7000-8000-00000000a002',
    email: 'petr.svoboda@example.test',
    name: 'Petr Svoboda',
    role: 'customer',
  },
  {
    id: 'd0000000-0000-7000-8000-00000000a003',
    email: 'eva.dvorakova@example.test',
    name: 'Eva Dvořáková',
    role: 'customer',
  },
  {
    id: 'd0000000-0000-7000-8000-00000000a0ad',
    email: 'admin@example.test',
    name: 'Admin SoleCheck',
    role: 'admin',
  },
] as const;

const SELLERS = DEV_USERS.filter((u) => u.role === 'customer');

function listingId(index: number): string {
  return `d0000000-0000-7000-8000-${(0xb000 + index).toString(16).padStart(12, '0')}`;
}

/** Deterministic, plausible values per listing index. */
function listingValues(index: number) {
  return {
    sizeEu: 38 + (index % 9) + (index % 2) * 0.5,
    condition: index % 3 === 0 ? 'new' : 'used',
    priceCzk: 1_500 + ((index * 733) % 9_000),
    authenticityPct: 90 + (index % 10) + 0.25,
    conditionScore: index % 3 === 0 ? 10 : 6 + (index % 4),
  };
}

export function assertDevSeedAllowed(appEnv: string | undefined): void {
  if (appEnv === 'production') {
    throw new DevSeedRefused(
      'dev seed refused: APP_ENV=production (fictional dev data never goes to production)',
    );
  }
}

async function upsertUsers(client: pg.ClientBase): Promise<void> {
  for (const u of DEV_USERS) {
    await client.query(
      `insert into public.users (id, email, name, role, email_verified, terms_accepted_at, terms_version)
       values ($1, $2, $3, $4::public.user_role, true, now(), 'draft-1')
       on conflict (id) do update set email = excluded.email, name = excluded.name, role = excluded.role
       where (users.email, users.name, users.role) is distinct from (excluded.email, excluded.name, excluded.role)`,
      [u.id, u.email, u.name, u.role],
    );
  }
}

/** draft → (6 photos) → checking → active with a completed check, the path § 6.1 allows. */
async function publishListing(client: pg.ClientBase, index: number, productSku: string): Promise<boolean> {
  const id = listingId(index);
  const seller = SELLERS[index % SELLERS.length];
  if (!seller) throw new Error('no dev sellers');
  const v = listingValues(index);
  const inserted = await client.query(
    `insert into public.listings (id, product_id, seller_id, size_eu, condition, price_czk, description)
     select $1, p.id, $2, $3, $4::public.listing_condition, $5, $6
     from public.products p where p.sku = $7
     on conflict (id) do nothing
     returning id`,
    [id, seller.id, v.sizeEu, v.condition, v.priceCzk, 'Testovací inzerát z vývojových dat.', productSku],
  );
  if (inserted.rowCount === 0) return false;

  for (const [position, angle] of ANGLES.entries()) {
    const photoId = crypto.randomUUID();
    await client.query(
      `insert into public.listing_photos
         (listing_id, url, thumb_url, angle, position, width, height, byte_size, sha256)
       values ($1, $2, $3, $4::public.photo_angle, $5, 1600, 1200, 400000, $6)`,
      [
        id,
        `listings/${id}/${photoId}.jpg`,
        `listings/${id}/${photoId}_t.jpg`,
        angle,
        position,
        PLACEHOLDER_SHA256,
      ],
    );
  }
  await client.query(`update public.listings set status = 'checking' where id = $1`, [id]);
  const check = await client.query<{ id: string }>(
    `insert into public.ai_checks
       (listing_id, status, verdict, authenticity_pct, condition_score, defects, details,
        model_version, model_id, attempts, duration_ms, completed_at)
     values ($1, 'completed', 'ok', $2, $3, $4::jsonb, $5::jsonb, 'seed', 'seed', 1, 0, now())
     returning id`,
    [
      id,
      v.authenticityPct,
      v.conditionScore,
      JSON.stringify(
        v.conditionScore < 10
          ? [{ code: 'toe_crease', label_cs: 'Lehké pomačkání špičky', angle: 'toe', severity: 'minor' }]
          : [],
      ),
      JSON.stringify({ summary_cs: 'Vývojová data, nejde o skutečnou kontrolu.' }),
    ],
  );
  await client.query(
    `update public.listings
        set status = 'active', current_ai_check_id = $2, ai_condition_score = $3,
            ai_authenticity_pct = $4, published_at = now() - make_interval(hours => $5)
      where id = $1`,
    [id, check.rows[0]?.id, v.conditionScore, v.authenticityPct, index],
  );
  return true;
}

/** Returns how many listings this run created (0 on a repeated run). */
export async function seedDev(client: pg.ClientBase, appEnv: string | undefined): Promise<number> {
  assertDevSeedAllowed(appEnv);
  return inSystemTransaction(client, async () => {
    await upsertUsers(client);
    let created = 0;
    for (let index = 0; index < LISTINGS; index += 1) {
      const product = SEED_PRODUCTS[index % SEED_PRODUCTS.length];
      if (!product) throw new Error('empty catalogue');
      if (await publishListing(client, index, product.sku)) created += 1;
    }
    return created;
  });
}
