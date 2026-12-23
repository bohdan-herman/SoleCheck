import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { inSystemTransaction } from './seed/db.ts';

/**
 * plan.md M4.1: the migrations on a database whose owner is an ordinary role,
 * neither superuser nor BYPASSRLS. The Docker owner is a superuser, so a
 * function that relies on its owner seeing everything works locally and fails
 * elsewhere, as `app.is_reported_conversation` of 0002 did.
 */
const SUPERUSER = process.env.DATABASE_URL ?? '';
const RUNTIME_PASSWORD = 'solecheck_app_local';
const suffix = crypto.randomUUID().replaceAll('-', '').slice(0, 12);
const DATABASE = `solecheck_plain_${suffix}`;
const OWNER = `solecheck_plain_owner_${suffix}`;

function urlFor(user: string, password: string): string {
  const url = new URL(SUPERUSER);
  url.username = user;
  url.password = password;
  url.pathname = `/${DATABASE}`;
  return url.toString();
}

describe('migrations under an owner without BYPASSRLS', () => {
  const superuser = new pg.Client({ connectionString: SUPERUSER });
  const runtime = new pg.Client({ connectionString: urlFor('solecheck_app', RUNTIME_PASSWORD) });
  const ids = { seller: '', buyer: '', stranger: '', reported: '', quiet: '' };

  beforeAll(async () => {
    await superuser.connect();
    await superuser.query(
      `create role ${OWNER} login password '${suffix}' nosuperuser nobypassrls nocreatedb nocreaterole`,
    );
    await superuser.query(`create database ${DATABASE} owner ${OWNER}`);
    const ownerUrl = urlFor(OWNER, suffix);
    const migrate = spawnSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
      encoding: 'utf8',
      cwd: join(import.meta.dirname, '..'),
      env: { ...process.env, DATABASE_URL: ownerUrl },
    });
    expect(migrate.status, migrate.stderr).toBe(0);

    const owner = new pg.Client({ connectionString: ownerUrl });
    await owner.connect();
    const insert = async (sql: string, params: unknown[]) =>
      (await owner.query<{ id: string }>(`${sql} returning id`, params)).rows[0]?.id ?? '';
    await inSystemTransaction(owner, async () => {
      for (const who of ['seller', 'buyer', 'stranger'] as const) {
        ids[who] = await insert(
          `insert into public.users (email, name, terms_accepted_at, terms_version) values ($1, $1, now(), 't')`,
          [`${who}@example.test`],
        );
      }
      const product = await insert(
        `insert into public.products (brand, model, colorway, primary_color, category, gender, sku)
         values ('Nike', 'Dunk', 'Test', 'black', 'lifestyle', 'unisex', $1)`,
        [suffix],
      );
      for (const conversation of ['reported', 'quiet'] as const) {
        const listing = await insert(
          `insert into public.listings (product_id, seller_id, size_eu, condition, price_czk)
           values ($1, $2, 43, 'used', 2000)`,
          [product, ids.seller],
        );
        ids[conversation] = await insert(
          `insert into public.conversations (listing_id, buyer_id, seller_id) values ($1, $2, $3)`,
          [listing, ids.buyer, ids.seller],
        );
        await insert(
          `insert into public.messages (conversation_id, sender_id, body, client_message_id, reported)
           values ($1, $2, 'text', gen_random_uuid(), $3)`,
          [ids[conversation], ids.seller, conversation === 'reported'],
        );
      }
    });
    await owner.end();
    await runtime.connect();
  }, 60_000);

  afterAll(async () => {
    await runtime.end();
    await superuser.query(`drop database if exists ${DATABASE} with (force)`);
    await superuser.query(`drop role if exists ${OWNER}`);
    await superuser.end();
  });

  async function seenBy(userId: string, role: 'customer' | 'admin') {
    await runtime.query('begin');
    try {
      await runtime.query(`select set_config('app.user_id', $1, true), set_config('app.role', $2, true)`, [
        userId,
        role,
      ]);
      const one = async (sql: string) => (await runtime.query<{ value: unknown }>(sql)).rows[0]?.value;
      return {
        conversations: await one(
          `select coalesce(json_agg(id order by id), '[]') as value from public.conversations`,
        ),
        messages: await one(`select count(*)::int as value from public.messages`),
        // Reading changes nothing about who is reading.
        settings: await one(
          `select json_build_array(current_setting('app.actor', true), current_setting('app.user_id'),
                                   current_setting('app.role')) as value`,
        ),
      };
    } finally {
      await runtime.query('rollback');
    }
  }

  it('shows an admin the reported conversation only', async () => {
    const admin = crypto.randomUUID();
    expect(await seenBy(admin, 'admin')).toEqual({
      conversations: [ids.reported],
      messages: 1,
      settings: ['', admin, 'admin'],
    });
  });

  it('shows participants both and a stranger none', async () => {
    const both = [ids.reported, ids.quiet].sort();
    expect(await seenBy(ids.buyer, 'customer')).toMatchObject({ conversations: both, messages: 2 });
    expect(await seenBy(ids.seller, 'customer')).toMatchObject({ conversations: both, messages: 2 });
    expect(await seenBy(ids.stranger, 'customer')).toMatchObject({ conversations: [], messages: 0 });
  });

  it('finds the pair of a conversation for its buyer, although the listing is a draft', async () => {
    await runtime.query('begin');
    await runtime.query(
      `select set_config('app.user_id', $1, true), set_config('app.role', 'customer', true)`,
      [ids.buyer],
    );
    const { rows } = await runtime.query(
      `select model, status, is_reserved, thumb_key from app.conversation_listing($1)`,
      [ids.quiet],
    );
    await runtime.query('rollback');
    expect(rows).toEqual([{ model: 'Dunk', status: 'withdrawn', is_reserved: false, thumb_key: null }]);
  });
});
