import { z } from 'zod';
import type { AppPrismaClient } from '../db/client.ts';
import { log } from '../security/log.ts';
import { RECEIPT_CHUNK, type PushSender, type PushStatus } from './expo-push.ts';
import { disablePushTokens } from './push-tokens.ts';

/**
 * Whether a notification has reached the phone is known only minutes after it
 * was sent (architecture.md § 11.2). What to ask for waits in KV, under a key
 * that sorts by time; there are ids in it, no tokens.
 */
export const RECEIPTS_PREFIX = 'push-receipts:';
const RECEIPT_AFTER_MS = 15 * 60_000;
/** Expo keeps receipts for a day. */
const KEEP_SECONDS = 24 * 60 * 60;
/** Still missing after this long: it is not coming. */
const GIVE_UP_AFTER_MS = 2 * 60 * 60_000;
const BATCHES_PER_RUN = 20;

const Pending = z.object({
  sentAt: z.number(),
  /** Ticket id → id of the `push_tokens` row. */
  tickets: z.record(z.string(), z.uuid()),
});

/** Expo's word for «the app is no longer there». */
export const isGone = ({ status, details }: PushStatus) =>
  status === 'error' && details?.error === 'DeviceNotRegistered';

export async function rememberTickets(
  cache: KVNamespace,
  tickets: Readonly<Record<string, string>>,
  sentAt: Date,
): Promise<void> {
  if (Object.keys(tickets).length === 0) return;
  const key = `${RECEIPTS_PREFIX}${sentAt.toISOString()}:${crypto.randomUUID()}`;
  await cache.put(key, JSON.stringify({ sentAt: sentAt.getTime(), tickets }), {
    expirationTtl: KEEP_SECONDS,
  });
}

type Deps = { prisma: AppPrismaClient; cache: KVNamespace; sender: PushSender };

async function checkBatch({ prisma, cache, sender }: Deps, key: string, now: Date): Promise<void> {
  const parsed = Pending.safeParse(await cache.get(key, 'json'));
  if (!parsed.success) {
    await cache.delete(key);
    return;
  }
  const { sentAt, tickets } = parsed.data;
  // One batch of the queue is one key, and it never has more tickets than fit into one question.
  const ids = Object.keys(tickets).slice(0, RECEIPT_CHUNK);
  const receipts = await sender.receipts(ids);
  const gone: string[] = [];
  for (const [id, receipt] of receipts) {
    if (receipt.status === 'ok') continue;
    log('warn', { event: 'push_receipt_failed', errorCode: receipt.details?.error ?? 'unknown' });
    const tokenId = tickets[id];
    if (isGone(receipt) && tokenId !== undefined) gone.push(tokenId);
  }
  await disablePushTokens(prisma, gone, new Date(sentAt));
  if (receipts.size >= ids.length || now.getTime() - sentAt > GIVE_UP_AFTER_MS) await cache.delete(key);
}

/** Cron: receipts of what was sent at least a quarter of an hour ago, the oldest first. */
export async function checkPushReceipts(deps: Deps, now = new Date()): Promise<void> {
  const { keys } = await deps.cache.list({ prefix: RECEIPTS_PREFIX, limit: BATCHES_PER_RUN });
  const due = `${RECEIPTS_PREFIX}${new Date(now.getTime() - RECEIPT_AFTER_MS).toISOString()}`;
  for (const { name } of keys) if (name < due) await checkBatch(deps, name, now);
}
