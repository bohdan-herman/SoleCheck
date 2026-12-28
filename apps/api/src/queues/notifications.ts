import type { AppPrismaClient } from '../server/db/client.ts';
import { withSystemContext } from '../server/db/request-context.ts';
import { quietly } from '../server/notify/delivery.ts';
import { composeNotice } from '../server/notify/compose.ts';
import {
  createPushSender,
  PUSH_CHUNK,
  type PushMessage,
  type PushSender,
  type PushStatus,
} from '../server/notify/expo-push.ts';
import { NotificationJob } from '../server/notify/job.ts';
import { disablePushTokens, pushTargets } from '../server/notify/push-tokens.ts';
import { isGone, rememberTickets } from '../server/notify/receipts.ts';
import { errorFields } from '../server/security/error-code.ts';
import { log } from '../server/security/log.ts';
import { RequestServices } from '../server/services.ts';

const RETRY_SECONDS = 60;

type Job = { source: Message; job: NotificationJob };
/** One push for one device. */
type Push = { tokenId: string; message: PushMessage };
/** All pushes of one queue message; they are sent, and if need be tried again, together. */
type Bundle = { source: Message; pushes: Push[] };

function readJobs(batch: MessageBatch): Job[] {
  return batch.messages.flatMap((source) => {
    const parsed = NotificationJob.safeParse(source.body);
    if (parsed.success) return [{ source, job: parsed.data }];
    log('error', { event: 'queue_message_invalid', queue: batch.queue });
    source.ack();
    return [];
  });
}

/** The texts and devices of every job that still has something to say. */
async function prepare(prisma: AppPrismaClient, jobs: readonly Job[]): Promise<Bundle[]> {
  return withSystemContext(prisma, async (tx) => {
    const notices = [];
    for (const { source, job } of jobs) notices.push({ source, notice: await composeNotice(tx, job) });
    const targets = await pushTargets(
      tx,
      notices.flatMap(({ notice }) => (notice ? [notice.userId] : [])),
    );
    return notices.map(({ source, notice }) => ({
      source,
      pushes: notice
        ? (targets.get(notice.userId) ?? []).map(({ id, token }) => ({
            tokenId: id,
            message: { to: token, title: notice.title, data: notice.data },
          }))
        : [],
    }));
  });
}

/** Whole bundles into requests of at most PUSH_CHUNK, so that a failed request repeats nothing already sent. */
export function toChunks(bundles: readonly Bundle[]): Bundle[][] {
  const chunks: Bundle[][] = [];
  let size = Infinity;
  for (const bundle of bundles) {
    if (size + bundle.pushes.length > PUSH_CHUNK) {
      chunks.push([]);
      size = 0;
    }
    chunks.at(-1)?.push(bundle);
    size += bundle.pushes.length;
  }
  return chunks;
}

type Deps = { prisma: AppPrismaClient; cache: KVNamespace; sender: PushSender };

/** What Expo says right away: devices already gone, and tickets to ask about later. */
async function recordAnswers(
  { prisma, cache }: Deps,
  pushes: readonly Push[],
  answers: readonly PushStatus[],
  sentAt: Date,
): Promise<void> {
  const tickets: Record<string, string> = {};
  const gone: string[] = [];
  for (const [i, answer] of answers.entries()) {
    const tokenId = pushes[i]?.tokenId;
    if (tokenId === undefined) continue;
    if (answer.status === 'ok') {
      if (answer.id !== undefined) tickets[answer.id] = tokenId;
      continue;
    }
    log('warn', { event: 'push_failed', errorCode: answer.details?.error ?? 'unknown' });
    if (isGone(answer)) gone.push(tokenId);
  }
  await disablePushTokens(prisma, gone, sentAt);
  await rememberTickets(cache, tickets, sentAt);
}

async function sendChunk(deps: Deps, bundles: readonly Bundle[]): Promise<void> {
  const pushes = bundles.flatMap((bundle) => bundle.pushes);
  // Before the request: a device registering while it runs must not be taken for one that is gone.
  const sentAt = new Date();
  let answers: PushStatus[];
  try {
    answers = await deps.sender.send(pushes.map(({ message }) => message));
  } catch (error) {
    log('error', {
      event: 'push_request_failed',
      ...errorFields(error),
      count: pushes.length,
    });
    for (const { source } of bundles) source.retry({ delaySeconds: RETRY_SECONDS });
    return;
  }
  // Sent: nothing that goes wrong from here on may send it again.
  for (const { source } of bundles) source.ack();
  await quietly('push_answers', () => recordAnswers(deps, pushes, answers, sentAt));
}

export async function deliverNotifications(deps: Deps, batch: MessageBatch): Promise<void> {
  const jobs = readJobs(batch);
  if (jobs.length === 0) return;
  const bundles = await prepare(deps.prisma, jobs);
  for (const { source, pushes } of bundles) if (pushes.length === 0) source.ack();
  const toSend = bundles.filter(({ pushes }) => pushes.length > 0);
  for (const chunk of toChunks(toSend)) await sendChunk(deps, chunk);
}

/** Queue `notifications`: pushes for people with no open socket (architecture.md § 11.2). */
export async function consumeNotifications(batch: MessageBatch, env: Env): Promise<void> {
  const services = new RequestServices(env);
  try {
    const deps = { prisma: services.prisma, cache: env.CACHE, sender: createPushSender(env) };
    await deliverNotifications(deps, batch);
  } finally {
    await services.dispose();
  }
}
