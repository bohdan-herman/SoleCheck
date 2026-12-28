import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext } from '../db/request-context.ts';
import type { Hub } from '../realtime/hub.ts';
import { errorFields } from '../security/error-code.ts';
import { log } from '../security/log.ts';
import { getBadges } from './badges.ts';
import type { NotificationQueue } from './job.ts';

/** What telling people about a change needs. Always after the commit of the change itself. */
export type Delivery = { prisma: AppPrismaClient; hub: Hub; queue: NotificationQueue };

/** Runs an announcement; if it fails, only the log knows. The change it is about has already happened. */
export async function quietly(event: string, work: () => Promise<void>): Promise<void> {
  try {
    await work();
  } catch (error) {
    log('error', {
      event: 'announce_failed',
      reason: event,
      ...errorFields(error),
    });
  }
}

/** Fresh counts for the user's open devices. */
export async function deliverBadges({ prisma, hub }: Delivery, userId: string): Promise<void> {
  const badges = await withSystemContext(prisma, async (tx) => {
    const user = await tx.user.findUnique({ where: { id: userId }, select: { role: true } });
    return user && getBadges(tx, userId, user.role);
  });
  if (badges) await hub.deliver(userId, [{ type: 'badges', data: badges }]);
}
