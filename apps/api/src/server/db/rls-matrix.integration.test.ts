import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { testPrisma } from '../../test/db.ts';
import { addAllPhotos, createActiveListing, createInReview, createMarketplace } from '../../test/fixtures.ts';
import { withSystemContext, type Tx } from './request-context.ts';

/**
 * plan.md M8.2 (architecture.md § 10.4), directly in Postgres as
 * `solecheck_app`: a user gets nothing of another one's rows, whatever the
 * services forget. The tables and the policies come from the catalogue of the
 * database, so a new table without protection, or without a row here, fails.
 */
const prisma = testPrisma();
let m: Awaited<ReturnType<typeof createMarketplace>>;

const NIGHT = '1900-01-01';
const stripeEventId = `evt_${crypto.randomUUID()}`;

beforeAll(async () => {
  m = await createMarketplace(prisma);
  await addAllPhotos(prisma, m.draft.id);
  const userId = m.users.seller.id;
  await withSystemContext(prisma, async (tx) => {
    const expiresAt = new Date(Date.now() + 60 * 60_000);
    await tx.authSession.create({ data: { userId, token: crypto.randomUUID(), expiresAt } });
    await tx.authAccount.create({ data: { userId, providerId: 'credential', accountId: userId } });
    await tx.authVerification.create({
      data: { identifier: m.users.seller.email, value: 'hash', expiresAt },
    });
    await tx.aiCheck.create({
      data: { listingId: m.draft.id, status: 'queued', modelVersion: 'test', modelId: 'test' },
    });
    await tx.stripeEvent.create({ data: { id: stripeEventId, type: 'test' } });
    await tx.ledgerCheck.createMany({
      data: { night: new Date(NIGHT), mismatches: 0 },
      skipDuplicates: true,
    });
  });
});
afterAll(() => prisma.$disconnect());

type Row = { column: string; value: string };
const row = (column: string, value: string): Row => ({ column, value });

/** A row of `seller` or `buyer` in every table that says anything about a person, or belongs to nobody but us. */
const PRIVATE: Record<string, () => Row> = {
  users: () => row('id', m.users.seller.id),
  auth_sessions: () => row('user_id', m.users.seller.id),
  auth_accounts: () => row('user_id', m.users.seller.id),
  auth_verifications: () => row('identifier', m.users.seller.email),
  listings: () => row('id', m.draft.id),
  listing_photos: () => row('listing_id', m.draft.id),
  ai_checks: () => row('listing_id', m.draft.id),
  payments: () => row('id', m.payment.id),
  orders: () => row('id', m.order.id),
  order_items: () => row('id', m.orderItem.id),
  conversations: () => row('id', m.conversation.id),
  messages: () => row('id', m.message.id),
  message_reports: () => row('id', m.report.id),
  push_tokens: () => row('id', m.pushToken.id),
  ledger_accounts: () => row('id', m.sellerPending.id),
  ledger_transactions: () => row('id', m.ledgerTx.id),
  ledger_entries: () => row('account_id', m.sellerPending.id),
  payout_details: () => row('user_id', m.users.seller.id),
  payout_requests: () => row('id', m.payout.id),
  idempotency_keys: () => row('key', m.idempotencyKey.key),
  audit_log: () => row('id', m.audit.id),
  ledger_checks: () => row('night', NIGHT),
  stripe_events: () => row('id', stripeEventId),
};
/** What everybody may read. Writing is up to the administrators, see below. */
const PUBLIC: Record<string, () => Row> = {
  products: () => row('id', m.listing.productId),
};

const Names = z.array(z.object({ name: z.string() }));
const Probe = z.object({
  seen: z.number(),
  /** Rows, or `denied` by a policy or a missing privilege. */
  updated: z.union([z.number(), z.string()]),
  deleted: z.union([z.number(), z.string()]),
  inserted: z.union([z.number(), z.string()]),
});
type Probe = z.infer<typeof Probe>;
type Actor = { userId?: string; role?: 'customer' | 'admin' };

class Undo extends Error {}

/**
 * Reads a row, writes it, deletes it and adds a copy of it as `actor`. What
 * worked is taken back. The names go into the SQL through `format('%I')`: a
 * table cannot be a parameter. The value has no type there, so it takes the one
 * of the column and its index is used, also in a large local database.
 */
async function probe(table: string, { column, value }: Row, actor: Actor): Promise<Probe> {
  let result: unknown;
  const attempt = async (tx: Tx) => {
    const [copy] = z.array(z.object({ found: z.string() })).parse(
      await tx.$queryRaw`
        select set_config('app.actor', 'system', true),
               query_to_xml(format('select to_jsonb(t) as j from public.%I t where %I = %L limit 1',
                                   ${table}::text, ${column}::text, ${value}::text), false, true, '')::text as found`,
    );
    expect(copy?.found, `${table} has a row to protect`).toContain('<j>');
    await tx.$executeRaw`
      select set_config('test.table', ${table}, true), set_config('test.column', ${column}, true),
             set_config('test.value', ${value}, true)`;
    await tx.$executeRaw`
      do $$
      declare
        tab text := current_setting('test.table');
        col text := current_setting('test.column');
        val text := current_setting('test.value');
        cols text;
        copy jsonb;
      begin
        select string_agg(format('%I', c.column_name), ', ') into cols
        from information_schema.columns c
        where c.table_schema = 'public' and c.table_name = tab and c.is_generated = 'NEVER';
        execute format('select to_jsonb(t) from public.%I t where %I = %L limit 1', tab, col, val) into copy;
        perform set_config('test.copy', copy::text, true), set_config('test.columns', cols, true);
      end $$`;
    await tx.$executeRaw`
      select set_config('app.actor', '', true), set_config('app.user_id', ${actor.userId ?? ''}, true),
             set_config('app.role', ${actor.role ?? ''}, true)`;
    await tx.$executeRaw`
      do $$
      declare
        tab text := current_setting('test.table');
        col text := current_setting('test.column');
        val text := current_setting('test.value');
        cols text := current_setting('test.columns');
        n integer;
        result jsonb := '{}';
      begin
        execute format('select count(*) from public.%I t where %I = %L', tab, col, val) into n;
        result := result || jsonb_build_object('seen', n);
        begin
          execute format('update public.%I set %I = %I where %I = %L', tab, col, col, col, val);
          get diagnostics n = row_count;
          result := result || jsonb_build_object('updated', n);
        exception
          when insufficient_privilege then result := result || jsonb_build_object('updated', 'denied');
          when others then result := result || jsonb_build_object('updated', sqlerrm);
        end;
        begin
          execute format('insert into public.%I (%s) select %s from jsonb_populate_record(null::public.%I, %L)',
                         tab, cols, cols, tab, current_setting('test.copy'));
          get diagnostics n = row_count;
          result := result || jsonb_build_object('inserted', n);
        exception
          when insufficient_privilege then result := result || jsonb_build_object('inserted', 'denied');
          when others then result := result || jsonb_build_object('inserted', sqlerrm);
        end;
        begin
          execute format('delete from public.%I where %I = %L', tab, col, val);
          get diagnostics n = row_count;
          result := result || jsonb_build_object('deleted', n);
        exception
          when insufficient_privilege then result := result || jsonb_build_object('deleted', 'denied');
          when others then result := result || jsonb_build_object('deleted', sqlerrm);
        end;
        perform set_config('test.result', result::text, true);
      end $$`;
    const [answer] = z
      .array(z.object({ result: z.string() }))
      .parse(await tx.$queryRaw`select current_setting('test.result') as result`);
    result = JSON.parse(answer?.result ?? 'null');
    throw new Undo();
  };
  await expect(prisma.$transaction(attempt)).rejects.toThrow(Undo);
  return Probe.parse(result);
}

const isNothing = (outcome: number | string) => outcome === 0 || outcome === 'denied';

describe('the tables of the database', () => {
  it('are all here, each with its policies in force', async () => {
    // Views as well: one would read with the rights of its owner.
    const tables = Names.parse(
      await prisma.$queryRaw`
        select c.relname::text as name from pg_class c
        where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
          and has_table_privilege('solecheck_app', c.oid, 'select, insert, update, delete')
        order by 1`,
    ).map(({ name }) => name);
    expect(tables).toEqual([...Object.keys(PRIVATE), ...Object.keys(PUBLIC)].sort());
    const open = await prisma.$queryRaw`
      select c.relname::text as name from pg_class c
      where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
        and has_table_privilege('solecheck_app', c.oid, 'select, insert, update, delete')
        and not (c.relrowsecurity and c.relforcerowsecurity
                 and exists (select 1 from pg_policy p where p.polrelid = c.oid))`;
    expect(open).toEqual([]);
  });

  it('are asked as the role of the Worker, which no policy leaves out', async () => {
    const [role] = await prisma.$queryRaw<unknown[]>`
      select rolname::text as name, rolsuper as super, rolbypassrls as bypass from pg_roles
      where rolname = current_user`;
    expect(role).toEqual({ name: 'solecheck_app', super: false, bypass: false });
  });
});

describe("somebody else's row", () => {
  it.each(Object.entries(PRIVATE))('in %s is not there for others', async (table, locate) => {
    const actors: Actor[] = [
      { userId: m.users.stranger.id, role: 'customer' },
      {},
      // The role alone makes nobody an administrator.
      { role: 'admin' },
    ];
    for (const actor of actors) {
      const { seen, updated, deleted, inserted } = await probe(table, locate(), actor);
      expect(seen).toBe(0);
      expect(updated).toSatisfy(isNothing);
      expect(deleted).toSatisfy(isNothing);
      // Nor can anybody make one up in another one's name.
      expect(inserted).toBe('denied');
    }
  });

  it('in products is for everybody to read and for no customer to write', async () => {
    const products = PUBLIC.products?.() ?? row('id', '');
    for (const actor of [{ userId: m.users.stranger.id, role: 'customer' as const }, {}]) {
      expect(await probe('products', products, actor)).toEqual({
        seen: 1,
        updated: 0,
        deleted: 'denied',
        inserted: 'denied',
      });
    }
  });
});

/**
 * Policies that are for administrators alone. The person the row is about has
 * the best chance to get through one, so that is who tries; a stranger is
 * tried above.
 */
type Attempt = { table: string; who: 'seller' | 'buyer'; what: keyof Probe };
const ADMIN_ONLY: Record<string, Attempt> = {
  products_admin_insert: { table: 'products', who: 'seller', what: 'inserted' },
  products_admin_update: { table: 'products', who: 'seller', what: 'updated' },
  ai_checks_admin_update: { table: 'ai_checks', who: 'seller', what: 'updated' },
  message_reports_admin_update: { table: 'message_reports', who: 'buyer', what: 'updated' },
  audit_log_select: { table: 'audit_log', who: 'seller', what: 'seen' },
  ledger_checks_admin_select: { table: 'ledger_checks', who: 'seller', what: 'seen' },
  payout_details_admin_select: { table: 'payout_details', who: 'buyer', what: 'seen' },
};

describe('a table only the system writes', () => {
  it('is not written by the people it is about, nor by administrators', async () => {
    const tables = Names.parse(
      await prisma.$queryRaw`
        select tablename::text as name from pg_policies where schemaname = 'public'
        group by tablename
        having count(*) filter (where cmd <> 'SELECT' and policyname <> tablename || '_system') = 0
        order by 1`,
    ).map(({ name }) => name);
    expect(tables).toEqual([
      'auth_accounts',
      'auth_sessions',
      'auth_verifications',
      'ledger_accounts',
      'ledger_checks',
      'ledger_entries',
      'ledger_transactions',
      'order_items',
      'orders',
      'payments',
      'payout_requests',
      'stripe_events',
    ]);
    for (const table of tables) {
      const own = PRIVATE[table]?.() ?? row('id', '');
      for (const [who, role] of [
        ['seller', 'customer'],
        ['buyer', 'customer'],
        ['admin', 'admin'],
      ] as const) {
        const { updated, deleted, inserted } = await probe(table, own, { userId: m.users[who].id, role });
        expect({ table, who, updated, deleted, inserted }).toEqual({
          table,
          who,
          updated: expect.toSatisfy(isNothing) as unknown,
          deleted: expect.toSatisfy(isNothing) as unknown,
          inserted: 'denied',
        });
      }
    }
  });
});

describe('a policy for administrators', () => {
  it('is in the list if it is for nobody else', async () => {
    const policies = Names.parse(
      await prisma.$queryRaw`
        select policyname::text as name from pg_policies
        where schemaname = 'public' and coalesce(qual, 'app.is_admin()') = 'app.is_admin()'
          and coalesce(with_check, 'app.is_admin()') = 'app.is_admin()'`,
    ).map(({ name }) => name);
    expect(policies.sort()).toEqual(Object.keys(ADMIN_ONLY).sort());
  });

  it.each(Object.entries(ADMIN_ONLY))('%s lets no customer through', async (_name, { table, who, what }) => {
    const locate = PRIVATE[table] ?? PUBLIC[table];
    if (!locate) throw new Error(`${table} is not in the lists`);
    const customer = await probe(table, locate(), { userId: m.users[who].id, role: 'customer' });
    expect(customer[what]).toSatisfy(isNothing);
    // The same person called an administrator would get through: it is the role that decides.
    const admin = await probe(table, locate(), { userId: m.users[who].id, role: 'admin' });
    expect(admin[what]).not.toSatisfy(isNothing);
  });

  it('does not let a customer become one', async () => {
    const promote = prisma.$transaction(async (tx) => {
      await tx.$executeRaw`select set_config('app.user_id', ${m.users.seller.id}, true),
                                  set_config('app.role', 'customer', true)`;
      await tx.user.update({
        where: { id: m.users.seller.id },
        data: { role: 'admin' },
        select: { id: true },
      });
    });
    await expect(promote).rejects.toThrow('role changes need another admin');
  });
});

describe('a conversation', () => {
  const change = (who: 'buyer' | 'seller', data: Record<string, unknown>) =>
    prisma.$transaction(async (tx) => {
      await tx.$executeRaw`select set_config('app.user_id', ${m.users[who].id}, true),
                                  set_config('app.role', 'customer', true)`;
      await tx.conversation.update({ where: { id: m.conversation.id }, data, select: { id: true } });
    });

  it('stays between the same two people, about the same pair', async () => {
    await expect(change('buyer', { sellerId: m.users.stranger.id })).rejects.toThrow('does not change');
    await expect(change('seller', { buyerId: m.users.stranger.id })).rejects.toThrow('does not change');
    await expect(change('seller', { listingId: m.draft.id })).rejects.toThrow('does not change');
  });

  it('is marked as read by everybody for themselves', async () => {
    const at = new Date();
    await expect(change('buyer', { sellerLastReadAt: at })).rejects.toThrow('for themselves');
    await expect(change('seller', { buyerLastReadAt: at })).rejects.toThrow('for themselves');
    await change('buyer', { buyerLastReadAt: at });
    await change('seller', { sellerLastReadAt: at });
  });
});

type Who = 'seller' | 'stranger' | 'admin';
/** Does it for somebody, says what the database thought of it, and takes it back. */
async function tryAs(who: Who, work: (tx: Tx) => Promise<unknown>): Promise<string> {
  let outcome = 'accepted';
  const attempt = async (tx: Tx) => {
    await tx.$executeRaw`select set_config('app.user_id', ${m.users[who].id}, true),
                                set_config('app.role', ${who === 'admin' ? 'admin' : 'customer'}, true)`;
    await work(tx);
    throw new Undo();
  };
  await prisma.$transaction(attempt).catch((error: unknown) => {
    if (!(error instanceof Undo)) outcome = error instanceof Error ? error.message : 'unknown';
  });
  return outcome;
}

/**
 * Migration 0022: a policy says whose row it is, this says which of its columns
 * its owner, or an administrator, may write. The columns come from the
 * catalogue, so a new one is the system's or fails here.
 */
describe('a column of the system', () => {
  const REFUSED = /only the system|role changes need another admin|listings_reservation_ck/;
  const Columns = z.array(z.object({ name: z.string(), type: z.string() }));
  const SAMPLES: Record<string, string> = {
    uuid: '00000000-0000-7000-8000-000000000001',
    'character varying': 'abc',
    text: 'abc',
    'timestamp with time zone': '2001-01-01T00:00:00Z',
    integer: '4321',
    smallint: '5',
    numeric: '42.5',
    boolean: 'true',
  };

  async function writable(
    who: Who,
    { table, id, enums }: { table: string; id: string; enums: Record<string, string> },
  ): Promise<string[]> {
    const columns = Columns.parse(
      await prisma.$queryRaw`
        select column_name::text as name, data_type::text as type from information_schema.columns
        where table_schema = 'public' and table_name = ${table} order by ordinal_position`,
    );
    const accepted: string[] = [];
    for (const { name, type } of columns) {
      const value = enums[name] ?? SAMPLES[type];
      if (value === undefined) throw new Error(`no value to try for ${table}.${name}`);
      const outcome = await tryAs(who, async (tx) => {
        await tx.$executeRaw`
          select set_config('test.table', ${table}, true), set_config('test.column', ${name}, true),
                 set_config('test.id', ${id}, true), set_config('test.value', ${value}, true)`;
        await tx.$executeRaw`
          do $$
          declare
            n integer;
          begin
            execute format('update public.%I set %I = %L where id = %L', current_setting('test.table'),
                           current_setting('test.column'), current_setting('test.value'), current_setting('test.id'));
            get diagnostics n = row_count;
            if n <> 1 then raise exception 'no row'; end if;
          end $$`;
      });
      if (outcome === 'accepted') accepted.push(name);
      // Half a reservation is none, for anybody.
      else expect(outcome, `${table}.${name}`).toMatch(REFUSED);
    }
    return accepted.sort();
  }

  it('in users is everything but the name and the phone, and the role for another admin', async () => {
    const own = { table: 'users', id: m.users.seller.id, enums: { role: 'admin' } };
    expect(await writable('seller', own)).toEqual(['name', 'phone', 'updated_at']);
    expect(await writable('admin', own)).toEqual(['name', 'phone', 'role', 'updated_at']);
  });

  it('in listings on sale is everything but the price and the description', async () => {
    const onSale = {
      table: 'listings',
      id: m.listing.id,
      enums: { condition: 'new', sale_type: 'auction', status: 'withdrawn', product_id: m.draft.productId },
    };
    const open = ['description', 'price_czk', 'status', 'updated_at', 'version'];
    expect(await writable('seller', onSale)).toEqual(open);
    expect(await writable('admin', onSale)).toEqual(open);
  });

  it('in a draft leaves its seller the pair as well, but no result of a check', async () => {
    const draft = {
      table: 'listings',
      id: m.draft.id,
      enums: {
        condition: 'new',
        sale_type: 'auction',
        status: 'checking',
        product_id: m.listing.productId,
      },
    };
    expect(await writable('seller', draft)).toEqual([
      'condition',
      'description',
      'price_czk',
      'product_id',
      'size_eu',
      'status',
      'updated_at',
      'version',
    ]);
  });

  it('is not filled in with a new listing either', async () => {
    const insert = (data: { aiConditionScore?: number; publishedAt?: Date }) =>
      tryAs('seller', (tx) =>
        tx.listing.create({ data: { sellerId: m.users.seller.id, productId: m.listing.productId, ...data } }),
      );
    expect(await insert({})).toBe('accepted');
    expect(await insert({ aiConditionScore: 10 })).toMatch('has not been checked');
    expect(await insert({ publishedAt: new Date() })).toMatch('has not been checked');
  });

  it('is emptied when a listing is reopened, not before', async () => {
    const nothing = {
      publishedAt: null,
      currentAiCheckId: null,
      aiConditionScore: null,
      aiAuthenticityPct: null,
    };
    const change = (data: object) =>
      tryAs('seller', (tx) => tx.listing.update({ where: { id: m.listing.id }, data }));
    expect(await change({ status: 'draft', ...nothing })).toBe('accepted');
    expect(await change({ status: 'withdrawn', ...nothing })).toMatch('only the system');
    expect(await change({ aiConditionScore: null, aiAuthenticityPct: null })).toMatch('only the system');
  });

  it('gets from an administrator only the numbers of the check they have decided', async () => {
    const { listing, check } = await createInReview(prisma, m.users.seller.id);
    const approve = (numbers: { aiConditionScore: number; aiAuthenticityPct: number }, reviewedBy: string) =>
      tryAs('admin', async (tx) => {
        await tx.aiCheck.update({
          where: { id: check.id },
          data: {
            status: 'reviewed',
            verdict: 'ok',
            conditionScore: 8,
            authenticityPct: 95.5,
            reviewedBy,
            reviewedAt: new Date(),
          },
        });
        await tx.listing.update({
          where: { id: listing.id },
          data: { status: 'active', publishedAt: new Date(), currentAiCheckId: check.id, ...numbers },
        });
      });
    const decided = { aiConditionScore: 8, aiAuthenticityPct: 95.5 };
    expect(await approve(decided, m.users.admin.id)).toBe('accepted');
    expect(await approve({ ...decided, aiConditionScore: 10 }, m.users.admin.id)).toMatch('only the system');
    expect(await approve(decided, m.users.stranger.id)).toMatch('only the system');
  });

  it('is not a reservation that has run out: clearing it is a part of a new price', async () => {
    const { listing } = await createActiveListing(prisma, m.users.seller.id);
    await withSystemContext(prisma, (tx) =>
      tx.listing.update({
        where: { id: listing.id },
        data: { reservedPaymentId: m.payment.id, reservedUntil: new Date(Date.now() - 1_000) },
      }),
    );
    const change = (data: object) =>
      tryAs('seller', (tx) => tx.listing.update({ where: { id: listing.id }, data }));
    expect(await change({ priceCzk: 1_900, reservedPaymentId: null, reservedUntil: null })).toBe('accepted');
    expect(await change({ reservedUntil: new Date(Date.now() + 60_000) })).toMatch('only the system');
  });
});

describe('the hash of a password', () => {
  it('is for the system; people learn which ways to sign in there are', async () => {
    const { id } = m.users.seller;
    const read = async (userId: string | null, role: 'customer' | 'admin') =>
      prisma.$transaction(async (tx) => {
        await tx.$executeRaw`select set_config('app.user_id', ${userId ?? ''}, true),
                                    set_config('app.role', ${role}, true)`;
        const methods = await tx.$queryRaw<unknown[]>`
          select providers, has_password as "hasPassword" from app.sign_in_methods(${id}::uuid)`;
        return { hashes: await tx.authAccount.count({ where: { userId: id } }), methods };
      });
    // The account of this seller was made without a password.
    const known = { hashes: 0, methods: [{ providers: ['credential'], hasPassword: false }] };
    expect(await read(id, 'customer')).toEqual(known);
    expect(await read(m.users.admin.id, 'admin')).toEqual(known);
    const unknown = { hashes: 0, methods: [] };
    expect(await read(m.users.stranger.id, 'customer')).toEqual(unknown);
    expect(await read(null, 'admin')).toEqual(unknown);
  });
});

describe('the audit log', () => {
  const write = (who: Who, entry: { action: string; targetType: string; targetId: string; data?: object }) =>
    tryAs(who, (tx) => tx.auditLog.createMany({ data: [{ actorId: m.users[who].id, ...entry }] }));
  const submit = () => ({ action: 'ai_check.submit', targetType: 'listing', targetId: m.draft.id });

  it('takes from a user only that they have asked for a check of their own pair', async () => {
    expect(await write('seller', submit())).toBe('accepted');
    for (const [who, entry] of [
      ['stranger', submit()],
      ['seller', { ...submit(), data: { decision: 'approve' } }],
      ['seller', { ...submit(), targetType: 'user' }],
      ['seller', { action: 'user.role_change', targetType: 'user', targetId: m.users.seller.id }],
      ['seller', { action: 'product.update', targetType: 'product', targetId: m.listing.productId }],
    ] as const) {
      expect(await write(who, entry)).toMatch('row-level security');
    }
  });

  it('takes from an administrator what the administration does in their name', async () => {
    const targetId = m.listing.id;
    for (const [action, targetType] of [
      ['ai_check.review', 'ai_check'],
      ['report.resolve', 'message_report'],
      ['iban.decrypt', 'payout_request'],
      ['product.create', 'product'],
      ['product.update', 'product'],
    ] as const) {
      expect(await write('admin', { action, targetType, targetId })).toBe('accepted');
      expect(await write('seller', { action, targetType, targetId })).toMatch('row-level security');
    }
    for (const action of ['user.role_change', 'user.delete', 'order.cancel', 'payout.mark_paid', 'made.up']) {
      expect(await write('admin', { action, targetType: 'user', targetId })).toMatch('row-level security');
    }
  });
});
