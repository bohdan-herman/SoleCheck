import { afterAll, describe, expect, it } from 'vitest';
import { createProduct, createUser } from '../../test/fixtures.ts';
import { testPrisma } from '../../test/db.ts';
import { withSystemContext } from './request-context.ts';

/** Every table of architecture.md § 5. */
const TABLES = [
  'users',
  'auth_sessions',
  'auth_accounts',
  'auth_verifications',
  'products',
  'listings',
  'listing_photos',
  'ai_checks',
  'orders',
  'order_items',
  'payments',
  'stripe_events',
  'conversations',
  'messages',
  'message_reports',
  'push_tokens',
  'ledger_accounts',
  'ledger_transactions',
  'ledger_entries',
  'payout_details',
  'payout_requests',
  'ledger_checks',
  'idempotency_keys',
  'audit_log',
];

describe('schema (plan.md M0.4)', () => {
  const prisma = testPrisma();
  afterAll(() => prisma.$disconnect());

  it('has every table of architecture.md § 5 and no auction tables', async () => {
    const rows = await prisma.$queryRaw<{ name: string }[]>`
      select table_name as name from information_schema.tables
      where table_schema = 'public' and table_type = 'BASE TABLE'`;
    const names = rows.map((r) => r.name);
    expect(names).toEqual(expect.arrayContaining(TABLES));
    for (const missing of ['auctions', 'bids', 'watchlist']) expect(names).not.toContain(missing);
  });

  it('rejects a listing with sale_type = auction (CHECK sale_type = fixed)', async () => {
    const [seller, product] = await Promise.all([createUser(prisma), createProduct(prisma)]);
    await expect(
      withSystemContext(prisma, (tx) =>
        tx.listing.create({ data: { productId: product.id, sellerId: seller.id, saleType: 'auction' } }),
      ),
    ).rejects.toThrow(/listings_sale_type_fixed_ck/);

    const draft = await withSystemContext(prisma, (tx) =>
      tx.listing.create({ data: { productId: product.id, sellerId: seller.id } }),
    );
    expect(draft).toMatchObject({ saleType: 'fixed', status: 'draft', version: 1 });
  });

  it('generates products.search_text for trigram search', async () => {
    const product = await createProduct(prisma);
    expect(product.searchText).toBe(`nike dunk low test ${product.sku.toLowerCase()}`);
  });

  it('keeps one live account per email regardless of case', async () => {
    const user = await createUser(prisma);
    await expect(
      withSystemContext(prisma, (tx) =>
        tx.user.create({
          data: {
            email: user.email.toUpperCase(),
            name: 'Druhý Účet',
            termsAcceptedAt: new Date(),
            termsVersion: 'draft-1',
          },
        }),
      ),
    ).rejects.toThrow(/users_email_live_key/);
  });
});
