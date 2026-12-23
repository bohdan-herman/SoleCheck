import type { PushData } from '@solecheck/contracts';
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

/** Null when there is nothing to say any more. Runs in the system context. */
export function composeNotice(tx: Tx, job: NotificationJob): Promise<Notice | null> {
  return job.kind === 'message' ? messageNotice(tx, job) : checkNotice(tx, job);
}
