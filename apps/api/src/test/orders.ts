import { createScheduledController } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { expect, vi } from 'vitest';
import worker from '../index.ts';
import type { AppPrismaClient } from '../server/db/client.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { NotificationJob } from '../server/notify/job.ts';
import { LogRedactedMailer, type MailMessage } from '../server/notify/mailer.ts';
import { callApi } from './api.ts';
import { randomIp } from './auth.ts';
import { bought, stateOf } from './checkout.ts';
import { createActiveListing } from './fixtures.ts';
import type { Person } from './sellers.ts';
import { deliverEvent, stripeEvent, type FakeStripe } from './stripe.ts';

type Prices = readonly (readonly [seller: Person, priceCzk: number])[];

/** A purchase paid through Stripe and our webhook; the orders by number, one for each seller. */
export async function paidPurchase(
  prisma: AppPrismaClient,
  stripe: FakeStripe,
  buyer: Person,
  pairs: Prices,
): Promise<{ paymentId: string; orderIds: string[]; listingIds: string[] }> {
  const listingIds: string[] = [];
  for (const [seller, priceCzk] of pairs) {
    listingIds.push((await createActiveListing(prisma, seller.id, { priceCzk })).listing.id);
  }
  const { payment } = await bought(buyer.token, listingIds);
  stripe.move(payment.id, 'succeeded');
  const res = await deliverEvent(stripeEvent('payment_intent.succeeded', stripe.of(payment.id)));
  expect(res.status).toBe(200);
  const { orders } = await stateOf(prisma, payment.id);
  expect(orders.every(({ paymentStatus }) => paymentStatus === 'paid')).toBe(true);
  return { paymentId: payment.id, orderIds: orders.map(({ id }) => id), listingIds };
}

/** A decision about an order as the app sends it; a new key unless given. */
export function decide(
  path: string,
  token: string | undefined,
  { key = crypto.randomUUID(), body }: { key?: string | null; body?: unknown } = {},
): Promise<Response> {
  return callApi(`/api/v1${path}`, {
    method: 'POST',
    headers: {
      'cf-connecting-ip': randomIp(),
      'content-type': 'application/json',
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
      ...(key === null ? {} : { 'idempotency-key': key }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}

/** The ledger of one order: `kind account amount`, in alphabetical order. Always balanced. */
export async function ledgerOf(prisma: AppPrismaClient, orderId: string): Promise<string[]> {
  const entries = await withSystemContext(prisma, (tx) =>
    tx.ledgerEntry.findMany({
      where: { transaction: { orderId } },
      include: { transaction: true, account: true },
    }),
  );
  expect(entries.reduce((sum, { amountCzk }) => sum + amountCzk, 0n)).toBe(0n);
  return entries
    .map(({ transaction, account, amountCzk }) => `${transaction.kind} ${account.kind} ${amountCzk}`)
    .sort();
}

/** What a seller has: waiting and ready to be paid out. */
export async function walletOf(prisma: AppPrismaClient, seller: Person) {
  const accounts = await withSystemContext(prisma, (tx) =>
    tx.ledgerAccount.findMany({ where: { ownerId: seller.id } }),
  );
  const balance = (kind: string) =>
    Number(accounts.find((account) => account.kind === kind)?.balanceCzk ?? 0n);
  return { pending: balance('seller_pending'), available: balance('seller_available') };
}

export const orderRow = (prisma: AppPrismaClient, id: string) =>
  withSystemContext(prisma, (tx) => tx.order.findUniqueOrThrow({ where: { id } }));

/** As if the parcel had been sent that long ago. */
export const shippedDaysAgo = (prisma: AppPrismaClient, id: string, days: number) =>
  withSystemContext(prisma, (tx) =>
    tx.order.update({ where: { id }, data: { shippedAt: new Date(Date.now() - days * 86_400_000) } }),
  );

export const runCron = (bindings: Partial<Env> = {}) =>
  worker.scheduled(createScheduledController({ cron: '*/5 * * * *' }), { ...env, ...bindings });

/** Pushes put into the queue and mails sent from now on. */
export function catchNews(): { jobs: NotificationJob[]; mails: MailMessage[] } {
  const news = { jobs: [] as NotificationJob[], mails: [] as MailMessage[] };
  vi.spyOn(env.NOTIFY_QUEUE, 'send').mockImplementation((job) => {
    news.jobs.push(NotificationJob.parse(job));
    return Promise.resolve({ metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } } });
  });
  vi.spyOn(LogRedactedMailer.prototype, 'send').mockImplementation((mail) => {
    news.mails.push(mail);
    return Promise.resolve('sent');
  });
  return news;
}
