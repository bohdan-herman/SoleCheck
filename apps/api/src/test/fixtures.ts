import { TERMS_VERSION } from '@solecheck/domain';
import type { AppPrismaClient } from '../server/db/client.ts';
import type { Prisma } from '../generated/prisma/client.ts';
import { withSystemContext, type Tx } from '../server/db/request-context.ts';

/**
 * Fictional rows for integration tests, written in the system context (as the
 * Queue, webhook and Cron do), so they work with RLS on. Emails use the
 * reserved `example.test` domain; every call makes unique values.
 */
export function createUser(prisma: AppPrismaClient, role: 'customer' | 'admin' = 'customer') {
  return withSystemContext(prisma, (tx) =>
    tx.user.create({
      data: {
        email: `user-${crypto.randomUUID()}@example.test`,
        name: 'Testovací Uživatel',
        role,
        termsAcceptedAt: new Date(),
        termsVersion: TERMS_VERSION,
      },
    }),
  );
}

export function createProduct(prisma: AppPrismaClient, data: Partial<Prisma.ProductCreateInput> = {}) {
  return withSystemContext(prisma, (tx) =>
    tx.product.create({
      data: {
        brand: 'Nike',
        model: 'Dunk Low',
        colorway: 'Test',
        primaryColor: 'black',
        category: 'lifestyle',
        gender: 'unisex',
        sku: `T${crypto.randomUUID().replaceAll('-', '').slice(0, 20).toUpperCase()}`,
        ...data,
      },
    }),
  );
}

const PHOTO_ANGLES = ['side', 'toe', 'heel', 'sole', 'label', 'box'] as const;

/** Six photo rows (keys only; no objects in R2), as P3 would leave them. */
export function addAllPhotos(prisma: AppPrismaClient, listingId: string) {
  return withSystemContext(prisma, (tx) =>
    tx.listingPhoto.createMany({
      data: PHOTO_ANGLES.map((angle, position) => ({
        listingId,
        angle,
        position,
        url: `listings/${listingId}/${crypto.randomUUID()}.jpg`,
        thumbUrl: `listings/${listingId}/${crypto.randomUUID()}_t.jpg`,
        width: 1600,
        height: 1200,
        byteSize: 400_000,
        sha256: 'a'.repeat(64),
      })),
    }),
  );
}

type ListingData = Partial<
  Pick<
    Prisma.ListingUncheckedCreateInput,
    'productId' | 'sizeEu' | 'condition' | 'priceCzk' | 'description' | 'publishedAt'
  >
> & { aiConditionScore?: number; aiAuthenticityPct?: number };

/** A complete draft (size, condition, price) of `sellerId`. */
export async function createDraft(prisma: AppPrismaClient, sellerId: string, data: ListingData = {}) {
  const productId = data.productId ?? (await createProduct(prisma)).id;
  return withSystemContext(prisma, (tx) =>
    tx.listing.create({
      data: {
        productId,
        sellerId,
        sizeEu: data.sizeEu ?? 43,
        condition: data.condition ?? 'used',
        priceCzk: data.priceCzk ?? 2_500,
        description: data.description ?? null,
      },
    }),
  );
}

/** A listing published the way § 6.1 allows: draft → checking → active with a completed AI check. */
export async function createActiveListing(prisma: AppPrismaClient, sellerId: string, data: ListingData = {}) {
  const draft = await createDraft(prisma, sellerId, data);
  await addAllPhotos(prisma, draft.id);
  const conditionScore = data.aiConditionScore ?? 9;
  const authenticityPct = data.aiAuthenticityPct ?? 97;
  return withSystemContext(prisma, async (tx) => {
    await tx.listing.update({ where: { id: draft.id }, data: { status: 'checking' } });
    const check = await tx.aiCheck.create({
      data: {
        listingId: draft.id,
        status: 'completed',
        verdict: 'ok',
        authenticityPct,
        conditionScore,
        modelVersion: 'l4scout-p1',
        modelId: '@cf/meta/llama-4-scout-17b-16e-instruct',
        completedAt: new Date(),
      },
    });
    const listing = await tx.listing.update({
      where: { id: draft.id },
      data: {
        status: 'active',
        currentAiCheckId: check.id,
        aiConditionScore: conditionScore,
        aiAuthenticityPct: authenticityPct,
        publishedAt: data.publishedAt ?? new Date(),
      },
    });
    return { listing, check };
  });
}

type CheckData = Partial<
  Pick<
    Prisma.AiCheckUncheckedCreateInput,
    | 'authenticityPct'
    | 'conditionScore'
    | 'verdict'
    | 'defects'
    | 'details'
    | 'rawOutput'
    | 'reviewReason'
    | 'createdAt'
    | 'attempts'
    | 'status'
    | 'completedAt'
  >
>;

/** A listing being checked whose check waits for a person, as the consumer leaves it (§ 9.4). */
export async function createInReview(prisma: AppPrismaClient, sellerId: string, check: CheckData = {}) {
  const draft = await createDraft(prisma, sellerId);
  await addAllPhotos(prisma, draft.id);
  return withSystemContext(prisma, async (tx) => {
    const listing = await tx.listing.update({ where: { id: draft.id }, data: { status: 'checking' } });
    const aiCheck = await tx.aiCheck.create({
      data: {
        listingId: draft.id,
        status: 'needs_review',
        reviewReason: 'low_authenticity',
        verdict: 'suspicious',
        authenticityPct: 71.25,
        conditionScore: 6,
        attempts: 1,
        modelVersion: 'ms31-p1',
        modelId: '@cf/mistralai/mistral-small-3.1-24b-instruct',
        completedAt: new Date(),
        ...check,
      },
    });
    return { listing, check: aiCheck };
  });
}

/** A platform ledger account (owner NULL) exists once (NULLS NOT DISTINCT). */
async function platformAccount(tx: Tx, kind: 'external_stripe') {
  return (
    (await tx.ledgerAccount.findFirst({ where: { ownerId: null, kind } })) ??
    tx.ledgerAccount.create({ data: { kind } })
  );
}

/**
 * One of every private row type around a sale of `seller`'s pair to `buyer`:
 * payment, paid order, conversation with a reported message, a second
 * unreported conversation, push token, wallet posting, payout, idempotency
 * key and audit entry.
 */
export async function createMarketplace(prisma: AppPrismaClient) {
  const [seller, buyer, otherBuyer, stranger, admin] = await Promise.all([
    createUser(prisma),
    createUser(prisma),
    createUser(prisma),
    createUser(prisma),
    createUser(prisma, 'admin'),
  ]);
  const { listing, check } = await createActiveListing(prisma, seller.id);
  const draft = await createDraft(prisma, seller.id);

  const rows = await withSystemContext(prisma, async (tx) => {
    const payment = await tx.payment.create({
      data: {
        buyerId: buyer.id,
        amountCzk: 2_600,
        status: 'succeeded',
        expiresAt: new Date(Date.now() + 20 * 60_000),
        idempotencyKey: crypto.randomUUID(),
      },
    });
    const order = await tx.order.create({
      data: {
        buyerId: buyer.id,
        sellerId: seller.id,
        paymentId: payment.id,
        number: BigInt(Date.now()) * 1000n + BigInt(Math.floor(Math.random() * 1000)),
        itemsCzk: 2_500,
        shippingCzk: 100,
        totalCzk: 2_600,
        shippingMethod: 'zasilkovna',
        shippingAddress: 'Z-BOX Testovací 1, Praha',
        recipientName: 'Testovací Kupující',
        recipientPhone: '+420777000000',
        recipientEmail: buyer.email,
        paymentStatus: 'paid',
        paidAt: new Date(),
      },
    });
    const orderItem = await tx.orderItem.create({
      data: { orderId: order.id, listingId: listing.id, priceCzk: 2_500 },
    });
    const conversation = await tx.conversation.create({
      data: { listingId: listing.id, buyerId: buyer.id, sellerId: seller.id, lastMessageAt: new Date() },
    });
    const message = await tx.message.create({
      data: {
        conversationId: conversation.id,
        senderId: seller.id,
        body: 'Ahoj, pár je k dispozici.',
        clientMessageId: crypto.randomUUID(),
        reported: true,
      },
    });
    const report = await tx.messageReport.create({
      data: { messageId: message.id, reporterId: buyer.id, reason: 'spam' },
    });
    const quietConversation = await tx.conversation.create({
      data: { listingId: listing.id, buyerId: otherBuyer.id, sellerId: seller.id },
    });
    const quietMessage = await tx.message.create({
      data: {
        conversationId: quietConversation.id,
        senderId: otherBuyer.id,
        body: 'Dobrý den, je cena konečná?',
        clientMessageId: crypto.randomUUID(),
      },
    });
    const pushToken = await tx.pushToken.create({
      data: { userId: buyer.id, token: `ExponentPushToken[${crypto.randomUUID()}]`, platform: 'android' },
    });
    const sellerPending = await tx.ledgerAccount.create({
      data: { ownerId: seller.id, kind: 'seller_pending' },
    });
    const stripe = await platformAccount(tx, 'external_stripe');
    const ledgerTx = await tx.ledgerTransaction.create({
      data: { kind: 'sale_paid', idempotencyKey: `sale_paid:${order.id}`, orderId: order.id },
    });
    await tx.ledgerEntry.createMany({
      data: [
        { transactionId: ledgerTx.id, accountId: stripe.id, amountCzk: -2_600n },
        { transactionId: ledgerTx.id, accountId: sellerPending.id, amountCzk: 2_600n },
      ],
    });
    const payoutDetails = await tx.payoutDetails.create({
      data: {
        userId: seller.id,
        ibanEncrypted: 'v1:test:test',
        ibanLast4: '5399',
        accountHolder: 'Test Seller',
      },
    });
    const payout = await tx.payoutRequest.create({
      data: {
        userId: seller.id,
        amountCzk: 500,
        status: 'requested',
        ibanSnapshotEncrypted: 'v1:test:test',
        idempotencyKey: crypto.randomUUID(),
      },
    });
    const idempotencyKey = await tx.idempotencyKey.create({
      data: {
        userId: buyer.id,
        key: crypto.randomUUID(),
        route: 'POST /checkout',
        requestHash: 'b'.repeat(64),
      },
    });
    const audit = await tx.auditLog.create({
      data: { actorId: admin.id, action: 'test.fixture', targetType: 'listing', targetId: listing.id },
    });
    return {
      payment,
      order,
      orderItem,
      conversation,
      message,
      report,
      quietConversation,
      quietMessage,
      pushToken,
      sellerPending,
      ledgerTx,
      payoutDetails,
      payout,
      idempotencyKey,
      audit,
    };
  });

  return { users: { seller, buyer, otherBuyer, stranger, admin }, listing, check, draft, ...rows };
}
