import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { testPrisma } from '../../test/db.ts';
import {
  addAllPhotos,
  createActiveListing,
  createDraft,
  createMarketplace,
  createUser,
} from '../../test/fixtures.ts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { withRequestContext, withSystemContext, type RequestActor } from './request-context.ts';

/** plan.md M0.5: the database refuses what the state machines and journals forbid, for any actor. */
describe('integrity triggers (migration 0002)', () => {
  const prisma = testPrisma(2);
  let m: Awaited<ReturnType<typeof createMarketplace>>;
  let seller: RequestActor;

  beforeAll(async () => {
    m = await createMarketplace(prisma);
    seller = { kind: 'user', userId: m.users.seller.id, role: 'customer' };
  });
  afterAll(() => prisma.$disconnect());

  describe('listings_status_guard (§ 6.1)', () => {
    const setStatus = (
      actor: RequestActor | 'system',
      id: string,
      status: 'checking' | 'active' | 'draft' | 'withdrawn' | 'sold',
    ) =>
      actor === 'system'
        ? withSystemContext(prisma, (tx) => tx.listing.update({ where: { id }, data: { status } }))
        : withRequestContext(prisma, actor, (tx) => tx.listing.update({ where: { id }, data: { status } }));

    it('creates listings only as drafts', async () => {
      const draft = await createDraft(prisma, m.users.seller.id);
      await expect(
        withSystemContext(prisma, (tx) =>
          tx.listing.create({
            data: {
              productId: draft.productId,
              sellerId: m.users.seller.id,
              status: 'withdrawn',
              sizeEu: 42,
              condition: 'new',
              priceCzk: 900,
            },
          }),
        ),
      ).rejects.toThrow(/starts as draft/);
    });

    it('rejects a transition that § 6.1 does not have, even for the system', async () => {
      const draft = await createDraft(prisma, m.users.seller.id);
      await expect(setStatus('system', draft.id, 'sold')).rejects.toThrow(/draft -> sold is not allowed/);
      await expect(setStatus('system', m.listing.id, 'checking')).rejects.toThrow(
        /active -> checking is not allowed/,
      );
    });

    it('withdraws a draft, or a listing being checked, only for the system (§ 10.5)', async () => {
      const draft = await createDraft(prisma, m.users.seller.id);
      await expect(setStatus(seller, draft.id, 'withdrawn')).rejects.toThrow(/by the system only/);
      await addAllPhotos(prisma, draft.id);
      await setStatus(seller, draft.id, 'checking');
      await expect(setStatus(seller, draft.id, 'withdrawn')).rejects.toThrow(/by the system only/);
      await expect(setStatus('system', draft.id, 'withdrawn')).resolves.toMatchObject({
        status: 'withdrawn',
      });
    });

    it('puts nothing of a deleted seller back, not even for the system (migration 0019)', async () => {
      const { id } = await createUser(prisma);
      const { listing } = await createActiveListing(prisma, id);
      await setStatus('system', listing.id, 'withdrawn');
      await withSystemContext(prisma, (tx) =>
        tx.user.update({ where: { id }, data: { deletedAt: new Date() } }),
      );
      await expect(setStatus('system', listing.id, 'draft')).rejects.toThrow(/does not exist any more/);
      await expect(createDraft(prisma, id)).rejects.toThrow(/does not exist any more/);
    });

    it('needs all six photos before draft → checking', async () => {
      const draft = await createDraft(prisma, m.users.seller.id);
      await expect(setStatus(seller, draft.id, 'checking')).rejects.toThrow(/needs 6 photos/);
      await addAllPhotos(prisma, draft.id);
      await expect(setStatus(seller, draft.id, 'checking')).resolves.toMatchObject({ status: 'checking' });
    });

    it('never lets the seller publish, reject or sell their own listing', async () => {
      const draft = await createDraft(prisma, m.users.seller.id);
      await addAllPhotos(prisma, draft.id);
      await setStatus(seller, draft.id, 'checking');
      await expect(setStatus(seller, draft.id, 'active')).rejects.toThrow(/system or an admin only/);
    });

    it('lets the seller withdraw an active listing and reopen it as a draft', async () => {
      const { listing } = await createActiveListing(prisma, m.users.seller.id);
      await expect(setStatus(seller, listing.id, 'withdrawn')).resolves.toMatchObject({
        status: 'withdrawn',
      });
      await expect(setStatus(seller, listing.id, 'draft')).resolves.toMatchObject({ status: 'draft' });
    });

    it('returns a sold listing to sale only by the system or an admin', async () => {
      const { listing } = await createActiveListing(prisma, m.users.seller.id);
      await withSystemContext(prisma, (tx) =>
        tx.listing.update({ where: { id: listing.id }, data: { status: 'sold', soldOrderId: m.order.id } }),
      );
      await expect(setStatus(seller, listing.id, 'active')).rejects.toThrow(/system or an admin only/);
      await expect(
        withSystemContext(prisma, (tx) =>
          tx.listing.update({ where: { id: listing.id }, data: { status: 'active', soldOrderId: null } }),
        ),
      ).resolves.toMatchObject({ status: 'active' });
    });
  });

  describe('ledger (§ 8)', () => {
    it('refuses an unbalanced transaction at COMMIT', async () => {
      const idempotencyKey = `test:${crypto.randomUUID()}`;
      await expect(
        withSystemContext(prisma, async (tx) => {
          const ledgerTx = await tx.ledgerTransaction.create({
            data: { kind: 'adjustment', idempotencyKey },
          });
          await tx.ledgerEntry.create({
            data: { transactionId: ledgerTx.id, accountId: m.sellerPending.id, amountCzk: 100n },
          });
        }),
      ).rejects.toThrow(/unbalanced/);
      expect(
        await withSystemContext(prisma, (tx) =>
          tx.ledgerTransaction.count({
            where: { kind: 'adjustment', memo: null, orderId: null, entries: { none: {} } },
          }),
        ),
      ).toBe(0);
    });

    it('keeps the ledger and the audit log append-only', async () => {
      await expect(
        withSystemContext(prisma, (tx) =>
          tx.ledgerEntry.updateMany({ where: { accountId: m.sellerPending.id }, data: { amountCzk: 1n } }),
        ),
      ).rejects.toThrow(/permission denied|append-only/);
      await expect(
        withSystemContext(prisma, (tx) => tx.auditLog.deleteMany({ where: { id: m.audit.id } })),
      ).rejects.toThrow(/permission denied|append-only/);

      // The grants already stop the runtime role; the triggers stop the owner too.
      const triggers = await prisma.$queryRaw<{ name: string }[]>`
        select tgname as name from pg_trigger where not tgisinternal and tgname like '%append_only' order by 1`;
      expect(triggers.map((t) => t.name)).toEqual([
        'audit_log_append_only',
        'ledger_entries_append_only',
        'ledger_transactions_append_only',
      ]);
    });
  });

  describe('payout_requests_guard (§ 6.3, 0015)', () => {
    type Status = 'requested' | 'approved' | 'paid' | 'rejected';
    const now = new Date();
    const FIELDS: Record<Status, () => Prisma.PayoutRequestUncheckedUpdateInput> = {
      requested: () => ({}),
      approved: () => ({ decidedBy: m.users.admin.id, decidedAt: now }),
      paid: () => ({ decidedBy: m.users.admin.id, decidedAt: now, paidAt: now }),
      rejected: () => ({ decidedBy: m.users.admin.id, decidedAt: now, rejectReason: 'Test' }),
    };
    const move = (id: string, status: Status) =>
      withSystemContext(prisma, (tx) =>
        tx.payoutRequest.update({ where: { id }, data: { ...FIELDS[status](), status } }),
      );
    async function payoutIn(...steps: Status[]): Promise<string> {
      const { id: userId } = await createUser(prisma);
      const { id } = await withSystemContext(prisma, (tx) =>
        tx.payoutRequest.create({ data: { ...payoutFor(userId), status: 'requested' } }),
      );
      for (const status of steps) await move(id, status);
      return id;
    }
    const payoutFor = (userId: string) => ({
      userId,
      amountCzk: 500,
      ibanSnapshotEncrypted: 'v1:test:test',
      ibanLast4: '5399',
      accountHolder: 'Test',
      idempotencyKey: crypto.randomUUID(),
    });

    it.each<[Status, Status[], Status[]]>([
      ['requested', [], ['approved', 'paid', 'rejected']],
      ['approved', ['approved'], ['paid', 'rejected']],
      ['paid', ['paid'], []],
      ['rejected', ['rejected'], []],
    ])('lets a %s payout go only where § 6.3 says', async (from, steps, allowed) => {
      for (const to of ['requested', 'approved', 'paid', 'rejected'] as const) {
        const moved = move(await payoutIn(...steps), to);
        if (allowed.includes(to)) await expect(moved).resolves.toMatchObject({ status: to });
        else await expect(moved).rejects.toThrow(`payout transition ${from} -> ${to} is not allowed`);
      }
    });

    it('starts only as requested, once per person', async () => {
      const { id: userId } = await createUser(prisma);
      const insert = (data: Partial<Prisma.PayoutRequestUncheckedCreateInput>) =>
        withSystemContext(prisma, (tx) =>
          tx.payoutRequest.create({ data: { ...payoutFor(userId), status: 'requested', ...data } }),
        );
      await expect(insert({ ...(FIELDS.paid() as object), status: 'paid' })).rejects.toThrow(
        /starts as requested/,
      );
      await insert({});
      await expect(insert({})).rejects.toThrow(/Unique constraint/);
    });

    it('never changes whose it is, how much and where to', async () => {
      const id = await payoutIn();
      const other = await createUser(prisma);
      const changes: Prisma.PayoutRequestUncheckedUpdateInput[] = [
        { amountCzk: 5_000 },
        { userId: other.id },
        { ibanSnapshotEncrypted: 'v1:other:other' },
        { ibanLast4: '0000' },
        { accountHolder: 'Somebody' },
      ];
      for (const data of changes) {
        const update = withSystemContext(prisma, (tx) =>
          tx.payoutRequest.update({
            where: { id },
            data: { ...FIELDS.approved(), status: 'approved', ...data },
          }),
        );
        await expect(update).rejects.toThrow(/does not change/);
      }
    });

    it('needs with each status what belongs to it', async () => {
      const id = await payoutIn();
      const decided = { decidedBy: m.users.admin.id, decidedAt: now };
      const changes: Prisma.PayoutRequestUncheckedUpdateInput[] = [
        { status: 'approved' },
        { status: 'paid', ...decided },
        { status: 'rejected', ...decided },
        { status: 'approved', ...decided, bankReference: 'X' },
        { status: 'approved', ...decided, paidAt: now },
        { status: 'paid', ...decided, paidAt: now, rejectReason: 'Test' },
      ];
      for (const data of changes) {
        await expect(
          withSystemContext(prisma, (tx) => tx.payoutRequest.update({ where: { id }, data })),
        ).rejects.toThrow(/payout_requests_\w+_ck/);
      }
    });

    it('keeps only one end of its money in the ledger', async () => {
      const id = await payoutIn();
      await expect(
        withSystemContext(prisma, (tx) =>
          tx.ledgerTransaction.createMany({
            data: (['payout_paid', 'payout_rejected'] as const).map((kind) => ({
              kind,
              idempotencyKey: `${kind}:${id}`,
              payoutRequestId: id,
            })),
          }),
        ),
      ).rejects.toThrow(/Unique constraint/);
    });

    it('is written by the system alone, not by its owner or an admin', async () => {
      const id = await payoutIn();
      const { id: userId } = await createUser(prisma);
      const owner: RequestActor = { kind: 'user', userId, role: 'customer' };
      const admin: RequestActor = { kind: 'user', userId: m.users.admin.id, role: 'admin' };
      for (const actor of [owner, { ...admin, userId }]) {
        await expect(
          withRequestContext(prisma, actor, (tx) =>
            tx.payoutRequest.createMany({ data: [{ ...payoutFor(userId), status: 'requested' }] }),
          ),
        ).rejects.toThrow(/row-level security/);
      }
      const { count } = await withRequestContext(prisma, admin, (tx) =>
        tx.payoutRequest.updateMany({ where: { id }, data: { ...FIELDS.paid(), status: 'paid' } }),
      );
      expect(count).toBe(0);
    });
  });

  describe('messages (§ 5.12)', () => {
    it('cannot be edited, while read_at and hidden_at can be set', async () => {
      await expect(
        withSystemContext(prisma, (tx) =>
          tx.message.update({ where: { id: m.message.id }, data: { body: 'upraveno' } }),
        ),
      ).rejects.toThrow(/cannot be edited/);
      await expect(
        withSystemContext(prisma, (tx) =>
          tx.message.update({ where: { id: m.message.id }, data: { senderId: m.users.buyer.id } }),
        ),
      ).rejects.toThrow(/cannot be edited/);
      const read = await withRequestContext(
        prisma,
        { kind: 'user', userId: m.users.buyer.id, role: 'customer' },
        (tx) => tx.message.update({ where: { id: m.message.id }, data: { readAt: new Date() } }),
      );
      expect(read.readAt).not.toBeNull();
    });

    it('lets the recipient read and report, and only an admin hide', async () => {
      const update = (userId: string, role: 'customer' | 'admin', data: Prisma.MessageUpdateInput) =>
        withRequestContext(prisma, { kind: 'user', userId, role }, (tx) =>
          tx.message.update({ where: { id: m.message.id }, data }),
        );
      const { seller, buyer, admin } = m.users;
      await expect(update(seller.id, 'customer', { readAt: null })).rejects.toThrow(/only the recipient/);
      await expect(update(seller.id, 'customer', { reported: false })).rejects.toThrow(/only the recipient/);
      for (const { id } of [seller, buyer]) {
        await expect(update(id, 'customer', { hiddenAt: new Date() })).rejects.toThrow(/only an admin/);
      }
      expect((await update(buyer.id, 'customer', { reported: true })).reported).toBe(true);
      expect((await update(admin.id, 'admin', { hiddenAt: new Date() })).hiddenAt).not.toBeNull();
    });
  });

  describe('users_role_guard (§ 10.4)', () => {
    it('lets only another admin or the system change a role', async () => {
      const user = await createUser(prisma);
      const self: RequestActor = { kind: 'user', userId: user.id, role: 'customer' };
      const admin: RequestActor = { kind: 'user', userId: m.users.admin.id, role: 'admin' };
      await expect(
        withRequestContext(prisma, self, (tx) =>
          tx.user.update({ where: { id: user.id }, data: { role: 'admin' } }),
        ),
      ).rejects.toThrow(/another admin or the system/);
      await expect(
        withRequestContext(prisma, admin, (tx) =>
          tx.user.update({ where: { id: m.users.admin.id }, data: { role: 'customer' } }),
        ),
      ).rejects.toThrow(/another admin or the system/);
      await expect(
        withRequestContext(prisma, admin, (tx) =>
          tx.user.update({ where: { id: user.id }, data: { role: 'admin' } }),
        ),
      ).resolves.toMatchObject({ role: 'admin' });
    });
  });
});
