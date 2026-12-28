import { withSystemContext } from '../db/request-context.ts';
import type { AnnounceDeps } from '../checkout/announce.ts';
import { quietly } from '../notify/delivery.ts';
import { enqueueNotification } from '../notify/job.ts';
import { payoutPaidMail, payoutRejectedMail } from '../notify/mail-templates.ts';
import type { PayoutChange } from './payouts.ts';

/**
 * Tells the owner of a payout what has happened to it. On the open app always;
 * the end of it also by mail, and as a push when no app is open (design.md § 3.4).
 */
export function announcePayout(
  { delivery, mailer }: AnnounceDeps,
  { payoutId, status }: PayoutChange,
): Promise<void> {
  return quietly('payout.updated', async () => {
    const { userId, amountCzk, user } = await withSystemContext(delivery.prisma, (tx) =>
      tx.payoutRequest.findUniqueOrThrow({
        where: { id: payoutId },
        select: { userId: true, amountCzk: true, user: { select: { email: true } } },
      }),
    );
    const reached = await delivery.hub.deliver(userId, [
      { type: 'payout.updated', data: { payoutId, status } },
    ]);
    if (status !== 'paid' && status !== 'rejected') return;
    if (reached === 0) await enqueueNotification(delivery.queue, { kind: 'payout', payoutId, status });
    await quietly('payout_mail', async () => {
      const mail = status === 'paid' ? payoutPaidMail(amountCzk) : payoutRejectedMail(amountCzk);
      await mailer().send({ ...mail, to: user.email });
    });
  });
}
