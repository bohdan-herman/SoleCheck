import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Prisma } from '../../generated/prisma/client.ts';
import { testPrisma } from '../../test/db.ts';
import { addAllPhotos, createMarketplace } from '../../test/fixtures.ts';
import { withRequestContext, withSystemContext, type RequestActor, type Tx } from './request-context.ts';

/**
 * plan.md M0.5: one check per RLS policy (architecture.md § 10.4) — as
 * solecheck_app, every actor who is not entitled to a row sees 0 rows of it,
 * entitled actors see it, and system work sees everything.
 */
type Marketplace = Awaited<ReturnType<typeof createMarketplace>>;
type Who = 'seller' | 'buyer' | 'otherBuyer' | 'stranger' | 'admin';
const EVERYONE: readonly (Who | 'anonymous')[] = [
  'seller',
  'buyer',
  'otherBuyer',
  'stranger',
  'admin',
  'anonymous',
];

type Case = {
  name: string;
  sees: readonly (Who | 'anonymous')[];
  count: (tx: Tx, m: Marketplace) => Promise<number>;
};

/** Nights cannot be deleted; this one is never the latest, which the admins see. */
const OLD_NIGHT = new Date('1900-01-01');

const CASES: Case[] = [
  {
    name: 'users: own row and admin',
    sees: ['seller', 'admin'],
    count: (tx, m) => tx.user.count({ where: { id: m.users.seller.id } }),
  },
  {
    name: 'listings: a draft',
    sees: ['seller', 'admin'],
    count: (tx, m) => tx.listing.count({ where: { id: m.draft.id } }),
  },
  {
    name: 'listings: an active listing is public',
    sees: EVERYONE,
    count: (tx, m) => tx.listing.count({ where: { id: m.listing.id } }),
  },
  {
    name: 'listing_photos: photos of a draft',
    sees: ['seller', 'admin'],
    count: (tx, m) => tx.listingPhoto.count({ where: { listingId: m.draft.id, angle: 'box' } }),
  },
  {
    name: 'ai_checks: the current check of an active listing is public',
    sees: EVERYONE,
    count: (tx, m) => tx.aiCheck.count({ where: { id: m.check.id } }),
  },
  {
    name: 'ai_checks: a check of a draft',
    sees: ['seller', 'admin'],
    count: (tx, m) => tx.aiCheck.count({ where: { listingId: m.draft.id } }),
  },
  {
    name: 'orders: a paid order',
    sees: ['buyer', 'seller', 'admin'],
    count: (tx, m) => tx.order.count({ where: { id: m.order.id } }),
  },
  {
    name: 'order_items',
    sees: ['buyer', 'seller', 'admin'],
    count: (tx, m) => tx.orderItem.count({ where: { id: m.orderItem.id } }),
  },
  {
    name: 'payments',
    sees: ['buyer', 'admin'],
    count: (tx, m) => tx.payment.count({ where: { id: m.payment.id } }),
  },
  {
    name: 'conversations: with a report',
    sees: ['buyer', 'seller', 'admin'],
    count: (tx, m) => tx.conversation.count({ where: { id: m.conversation.id } }),
  },
  {
    name: 'conversations: without a report (admin excluded)',
    sees: ['otherBuyer', 'seller'],
    count: (tx, m) => tx.conversation.count({ where: { id: m.quietConversation.id } }),
  },
  {
    name: 'messages: in a reported conversation',
    sees: ['buyer', 'seller', 'admin'],
    count: (tx, m) => tx.message.count({ where: { id: m.message.id } }),
  },
  {
    name: 'messages: without a report (admin excluded)',
    sees: ['otherBuyer', 'seller'],
    count: (tx, m) => tx.message.count({ where: { id: m.quietMessage.id } }),
  },
  {
    name: 'message_reports: the reporter, not the sender',
    sees: ['buyer', 'admin'],
    count: (tx, m) => tx.messageReport.count({ where: { id: m.report.id } }),
  },
  {
    name: 'push_tokens: the owner only',
    sees: ['buyer'],
    count: (tx, m) => tx.pushToken.count({ where: { id: m.pushToken.id } }),
  },
  {
    name: 'ledger_accounts',
    sees: ['seller', 'admin'],
    count: (tx, m) => tx.ledgerAccount.count({ where: { id: m.sellerPending.id } }),
  },
  {
    name: 'ledger_entries',
    sees: ['seller', 'admin'],
    count: (tx, m) => tx.ledgerEntry.count({ where: { accountId: m.sellerPending.id } }),
  },
  {
    name: 'ledger_transactions',
    sees: ['seller', 'admin'],
    count: (tx, m) => tx.ledgerTransaction.count({ where: { id: m.ledgerTx.id } }),
  },
  {
    name: 'payout_details',
    sees: ['seller', 'admin'],
    count: (tx, m) => tx.payoutDetails.count({ where: { userId: m.users.seller.id } }),
  },
  {
    name: 'payout_requests',
    sees: ['seller', 'admin'],
    count: (tx, m) => tx.payoutRequest.count({ where: { id: m.payout.id } }),
  },
  {
    name: 'ledger_checks: admin only',
    sees: ['admin'],
    count: (tx) => tx.ledgerCheck.count({ where: { night: OLD_NIGHT } }),
  },
  {
    name: 'idempotency_keys: the owner only',
    sees: ['buyer'],
    count: (tx, m) =>
      tx.idempotencyKey.count({ where: { userId: m.idempotencyKey.userId, key: m.idempotencyKey.key } }),
  },
  {
    name: 'audit_log: admin only',
    sees: ['admin'],
    count: (tx, m) => tx.auditLog.count({ where: { id: m.audit.id } }),
  },
];

describe('row level security (architecture.md § 10.4)', () => {
  const prisma = testPrisma(2);
  let m: Marketplace;

  function actor(who: Who | 'anonymous'): RequestActor {
    if (who === 'anonymous') return { kind: 'anonymous' };
    const user = m.users[who];
    return { kind: 'user', userId: user.id, role: user.role };
  }

  beforeAll(async () => {
    m = await createMarketplace(prisma);
    await addAllPhotos(prisma, m.draft.id);
    await withSystemContext(prisma, (tx) =>
      tx.ledgerCheck.createMany({ data: { night: OLD_NIGHT, mismatches: 0 }, skipDuplicates: true }),
    );
    await withSystemContext(prisma, (tx) =>
      tx.aiCheck.create({
        data: { listingId: m.draft.id, status: 'queued', modelVersion: 'l4scout-p1', modelId: 'test' },
      }),
    );
  });
  afterAll(() => prisma.$disconnect());

  for (const c of CASES) {
    it(c.name, async () => {
      for (const who of EVERYONE) {
        const seen = await withRequestContext(prisma, actor(who), (tx) => c.count(tx, m));
        expect(seen, `${who} on ${c.name}`).toBe(c.sees.includes(who) ? 1 : 0);
      }
      expect(await withSystemContext(prisma, (tx) => c.count(tx, m)), 'system').toBe(1);
    });
  }

  it('hides an unpaid order from its seller (only the buyer sees the cart)', async () => {
    const { id: orderId, number, ...order } = m.order;
    const { id } = await withSystemContext(prisma, (tx) =>
      tx.order.create({ data: { ...order, number: number + 1n, paidAt: null, paymentStatus: 'pending' } }),
    );
    expect(id).not.toBe(orderId);
    const update = (data: Prisma.OrderUpdateInput) =>
      withSystemContext(prisma, (tx) => tx.order.update({ where: { id }, data }));
    const count = (who: Who) =>
      withRequestContext(prisma, actor(who), (tx) => tx.order.count({ where: { id } }));
    expect([await count('seller'), await count('buyer')]).toEqual([0, 1]);
    await update({ status: 'cancelled' });
    expect([await count('seller'), await count('buyer')]).toEqual([0, 1]);
    // Paid too late and refunded: never a sale, so never the seller's business either.
    await update({ paymentStatus: 'refunded' });
    expect([await count('seller'), await count('buyer')]).toEqual([0, 1]);
  });

  it('shows no orders, messages or conversations at all without app.user_id; the system sees them', async () => {
    const counts = (tx: Tx) =>
      Promise.all([tx.order.count(), tx.message.count(), tx.conversation.count(), tx.payment.count()]);
    // Without any transaction settings, as a raw query on the runtime role:
    const raw = await prisma.$queryRaw<{ orders: bigint; messages: bigint; conversations: bigint }[]>`
      select (select count(*) from public.orders) as orders,
             (select count(*) from public.messages) as messages,
             (select count(*) from public.conversations) as conversations`;
    expect(raw[0]).toEqual({ orders: 0n, messages: 0n, conversations: 0n });
    expect(await withRequestContext(prisma, { kind: 'anonymous' }, counts)).toEqual([0, 0, 0, 0]);
    for (const n of await withSystemContext(prisma, counts)) expect(n).toBeGreaterThan(0);
  });

  it('does not let a user write rows for someone else', async () => {
    await expect(
      withRequestContext(prisma, actor('stranger'), (tx) =>
        tx.pushToken.create({
          data: {
            userId: m.users.buyer.id,
            token: `ExponentPushToken[${crypto.randomUUID()}]`,
            platform: 'ios',
          },
        }),
      ),
    ).rejects.toThrow(/row-level security/);
    await expect(
      withRequestContext(prisma, actor('stranger'), (tx) =>
        tx.message.create({
          data: {
            conversationId: m.conversation.id,
            senderId: m.users.stranger.id,
            body: 'x',
            clientMessageId: crypto.randomUUID(),
          },
        }),
      ),
    ).rejects.toThrow(/row-level security/);
    const changed = await withRequestContext(prisma, actor('stranger'), (tx) =>
      tx.listing.updateMany({ where: { id: m.listing.id }, data: { priceCzk: 100 } }),
    );
    expect(changed.count).toBe(0);
  });
});
