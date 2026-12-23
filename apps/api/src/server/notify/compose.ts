import type { PushData } from '@solecheck/contracts';
import type { Prisma } from '../../generated/prisma/client.ts';
import { getPublicProfiles } from '../catalog/public-profile.ts';
import type { Tx } from '../db/request-context.ts';
import type { NotificationJob } from './job.ts';

/** A notification ready to be sent: to whom, what it says and what it opens. */
export type Notice = { userId: string; title: string; data: PushData };

type JobOf<K extends NotificationJob['kind']> = Extract<NotificationJob, { kind: K }>;

/** Who has written, never what (design.md D27): the text would stay on the lock screen. */
async function messageNotice(tx: Tx, { messageId, recipientId }: JobOf<'message'>): Promise<Notice | null> {
  const message = await tx.message.findUnique({
    where: { id: messageId },
    select: {
      senderId: true,
      conversationId: true,
      imageUrl: true,
      body: true,
      readAt: true,
      hiddenAt: true,
    },
  });
  // Read on another device in the meantime, or hidden by an administrator.
  if (!message || message.readAt !== null || message.hiddenAt !== null) return null;
  const { senderId, conversationId, imageUrl, body } = message;
  const name = (await getPublicProfiles(tx, [senderId])).get(senderId)?.name;
  if (name === undefined) return null;
  const isPhotoOnly = imageUrl !== null && body === null;
  return {
    userId: recipientId,
    title: isPhotoOnly ? `${name} poslal(a) fotku` : `Nová zpráva od ${name}`,
    data: { type: 'message.created', conversationId },
  };
}

const CHECK_OUTCOMES = {
  active: 'je zveřejněn',
  checking: 'čeká na ruční kontrolu',
  rejected: 'neprošel kontrolou',
} as const;

async function checkNotice(tx: Tx, { aiCheckId, status }: JobOf<'ai_check'>): Promise<Notice | null> {
  const check = await tx.aiCheck.findUnique({
    where: { id: aiCheckId },
    select: {
      status: true,
      listing: {
        select: {
          id: true,
          status: true,
          sellerId: true,
          product: { select: { brand: true, model: true } },
        },
      },
    },
  });
  if (check?.status !== status) return null;
  const { listing } = check;
  // Its seller has done something else with it since; they know best what.
  if (listing.status !== 'active' && listing.status !== 'checking' && listing.status !== 'rejected') {
    return null;
  }
  const { brand, model } = listing.product;
  return {
    userId: listing.sellerId,
    title: `Inzerát ${brand} ${model} ${CHECK_OUTCOMES[listing.status]}`,
    data: { type: 'ai_check.updated', listingId: listing.id },
  };
}

/** «Nike Dunk Low, Adidas Samba»: the pairs of an order without their colourways. */
export function modelsOf(
  items: readonly { listing: { product: { brand: string; model: string } } }[],
): string {
  return items.map(({ listing: { product } }) => `${product.brand} ${product.model}`).join(', ');
}

export const WITH_MODELS = {
  items: {
    orderBy: { id: 'asc' },
    select: { listing: { select: { product: { select: { brand: true, model: true } } } } },
  },
} as const satisfies Prisma.OrderInclude;

async function orderNotice(tx: Tx, { orderId, event }: JobOf<'order'>): Promise<Notice | null> {
  const order = await tx.order.findUnique({ where: { id: orderId }, include: WITH_MODELS });
  const isSold = event === 'sold';
  // Cancelled by an administrator in the meantime: that has a notification of its own.
  if (order?.paymentStatus !== (isSold ? 'paid' : 'refunded')) return null;
  return {
    userId: isSold ? order.sellerId : order.buyerId,
    title: isSold ? `Prodáno: ${modelsOf(order.items)}` : 'Objednávka byla zrušena, peníze vrátíme na kartu',
    data: { type: 'order.updated', orderId, role: isSold ? 'seller' : 'buyer' },
  };
}

/** Null when there is nothing to say any more. Runs in the system context. */
export function composeNotice(tx: Tx, job: NotificationJob): Promise<Notice | null> {
  switch (job.kind) {
    case 'message':
      return messageNotice(tx, job);
    case 'ai_check':
      return checkNotice(tx, job);
    case 'order':
      return orderNotice(tx, job);
  }
}
