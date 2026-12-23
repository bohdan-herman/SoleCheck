import type { PushTokenInput } from '@solecheck/contracts';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';

const DAY_MS = 24 * 60 * 60_000;
/** As long as a session lives without being used (server/auth/better-auth.ts): then nobody is signed in there. */
const UNUSED_AFTER_MS = 30 * DAY_MS;
/** Of one person; more would only be somebody making tokens up. */
const MAX_DEVICES = 20;

/**
 * `POST /me/push-tokens`. A token is one installation, so it belongs to
 * whoever is signed in there now: RLS would hide the previous owner's row from
 * the new one, hence the system context for this single write.
 */
export async function registerPushToken(
  prisma: AppPrismaClient,
  userId: string,
  { token, platform }: PushTokenInput,
): Promise<void> {
  const current = { userId, platform, lastSeenAt: new Date(), disabledAt: null };
  await withSystemContext(prisma, (tx) =>
    tx.pushToken.upsert({ where: { token }, create: { token, ...current }, update: current }),
  );
}

export type PushTarget = { id: string; token: string };

/** Where to reach these people, the most recently used devices first. System context. */
export async function pushTargets(
  tx: Tx,
  userIds: readonly string[],
  now = new Date(),
): Promise<ReadonlyMap<string, PushTarget[]>> {
  const rows = await tx.pushToken.findMany({
    where: {
      userId: { in: [...new Set(userIds)] },
      disabledAt: null,
      lastSeenAt: { gt: new Date(now.getTime() - UNUSED_AFTER_MS) },
    },
    orderBy: { lastSeenAt: 'desc' },
    select: { id: true, token: true, userId: true },
  });
  const targets = new Map<string, PushTarget[]>();
  for (const { userId, ...target } of rows) {
    const known = targets.get(userId) ?? [];
    if (known.length < MAX_DEVICES) targets.set(userId, [...known, target]);
  }
  return targets;
}

/** The app is gone from these devices, unless it has registered again since the push was sent. */
export async function disablePushTokens(
  prisma: AppPrismaClient,
  tokenIds: readonly string[],
  sentAt: Date,
): Promise<void> {
  if (tokenIds.length === 0) return;
  await withSystemContext(prisma, (tx) =>
    tx.pushToken.updateMany({
      where: { id: { in: [...tokenIds] }, disabledAt: null, lastSeenAt: { lt: sentAt } },
      data: { disabledAt: new Date() },
    }),
  );
}
