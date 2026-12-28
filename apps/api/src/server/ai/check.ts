import type { AiCheckOutput } from '@solecheck/contracts';
import {
  decideAiCheck,
  normalizeLabelSku,
  PHOTO_ANGLES,
  publicAiText,
  storedAuthenticityPct,
} from '@solecheck/domain';
import { Buffer } from 'node:buffer';
import type { AppPrismaClient } from '../db/client.ts';
import { withSystemContext, type Tx } from '../db/request-context.ts';
import { announceCheck, announceListing } from '../listings/announce.ts';
import { transitionListing } from '../listings/transition.ts';
import type { Delivery } from '../notify/delivery.ts';
import { errorFields } from '../security/error-code.ts';
import { log } from '../security/log.ts';
import type { AiConfig } from './config.ts';
import type { VisionModel } from './model-client.ts';
import type { AnglePhoto, ClaimedProduct } from './prompt.ts';
import type { AiCheckMessage } from './queue-message.ts';
import { askModel } from './run.ts';

/**
 * One AI check from the queue to its result (architecture.md § 9.2). The model
 * takes seconds and runs outside any transaction; before and after it, every
 * step is conditional on the status it expects, so a duplicate message, a
 * withdrawn check or Cron giving up can never be overwritten.
 */
export type AiCheckDeps = {
  prisma: AppPrismaClient;
  /** The seller may have P5 open, waiting. */
  delivery: Delivery;
  bucket: R2Bucket;
  model: VisionModel;
  config: AiConfig;
};

/** Seconds before the 2nd, 3rd and 4th attempt; after the 4th a person takes over. */
const RETRY_DELAYS_SECONDS = [30, 120, 300] as const;

export type AiCheckOutcome = { retryAfterSeconds: number | null };
const DONE: AiCheckOutcome = { retryAfterSeconds: null };

type Claimed = {
  attempt: number;
  product: ClaimedProduct;
  photos: { angle: AnglePhoto['angle']; url: string }[];
};

/** queued → running, for exactly one consumer; null when there is nothing (left) to do. */
async function claimCheck(
  prisma: AppPrismaClient,
  { aiCheckId, listingId }: AiCheckMessage,
  { modelId, modelVersion }: AiConfig,
): Promise<Claimed | null> {
  return withSystemContext(prisma, async (tx) => {
    const { count } = await tx.aiCheck.updateMany({
      where: { id: aiCheckId, listingId, status: 'queued' },
      // The model that answers, should it have been changed since the submit.
      data: { status: 'running', attempts: { increment: 1 }, modelId, modelVersion },
    });
    if (count === 0) return null;
    const { attempts, listing } = await tx.aiCheck.findUniqueOrThrow({
      where: { id: aiCheckId },
      select: {
        attempts: true,
        listing: {
          select: {
            condition: true,
            product: {
              select: { brand: true, model: true, colorway: true, sku: true, releaseDate: true },
            },
            photos: { orderBy: { position: 'asc' }, select: { angle: true, url: true } },
          },
        },
      },
    });
    const { releaseDate, ...product } = listing.product;
    return {
      attempt: attempts,
      photos: listing.photos,
      product: {
        ...product,
        releaseYear: releaseDate?.getUTCFullYear() ?? null,
        // Never null here: a listing without a condition cannot be submitted.
        condition: listing.condition ?? 'used',
      },
    };
  });
}

async function loadPhotos(bucket: R2Bucket, photos: Claimed['photos']): Promise<AnglePhoto[]> {
  if (photos.length !== PHOTO_ANGLES.length) throw new Error('photo row missing');
  return Promise.all(
    photos.map(async ({ angle, url }) => {
      const object = await bucket.get(url);
      if (!object) throw new Error('photo object missing');
      return { angle, jpegBase64: Buffer.from(await object.arrayBuffer()).toString('base64') };
    }),
  );
}

/** The listing's row lock comes first everywhere, so nothing here can deadlock with the seller. */
async function lockListing(tx: Tx, listingId: string) {
  const locked = await tx.$queryRaw<unknown[]>`
    select 1 from public.listings where id = ${listingId}::uuid for update`;
  if (locked.length === 0) return null;
  return tx.listing.findUniqueOrThrow({
    where: { id: listingId },
    select: { id: true, status: true, version: true, product: { select: { sku: true } } },
  });
}

type Result = { output: AiCheckOutput; durationMs: number };

/** running → completed and the listing on sale, or running → needs_review and nothing public changes. */
async function saveResult(
  { prisma, config }: AiCheckDeps,
  { aiCheckId, listingId }: AiCheckMessage,
  { output, durationMs }: Result,
): Promise<string> {
  return withSystemContext(prisma, async (tx) => {
    const listing = await lockListing(tx, listingId);
    if (listing?.status !== 'checking') {
      await tx.aiCheck.updateMany({
        where: { id: aiCheckId, status: 'running' },
        data: { status: 'failed', completedAt: new Date() },
      });
      return 'discarded';
    }
    const { verdict, reviewReason } = decideAiCheck(
      {
        authenticityPct: output.authenticity_pct,
        verdict: output.verdict,
        labelSkuRead: output.label_sku_read,
        angles: output.angle_checks,
      },
      { sku: listing.product.sku, thresholdPct: config.thresholdPct },
    );
    const authenticityPct = storedAuthenticityPct(output.authenticity_pct);
    const now = new Date();
    const { count } = await tx.aiCheck.updateMany({
      where: { id: aiCheckId, listingId, status: 'running' },
      data: {
        status: reviewReason === null ? 'completed' : 'needs_review',
        reviewReason,
        verdict,
        authenticityPct,
        conditionScore: output.condition_score,
        defects: output.defects,
        details: {
          angle_checks: output.angle_checks,
          label_sku_read: normalizeLabelSku(output.label_sku_read),
          summary_cs: output.summary_cs,
        },
        rawOutput: output,
        durationMs,
        completedAt: now,
      },
    });
    if (count === 0) return 'discarded';
    if (reviewReason !== null) return 'needs_review';
    const published = await transitionListing(tx, {
      listing,
      to: 'active',
      actor: 'system',
      data: {
        publishedAt: now,
        currentAiCheckId: aiCheckId,
        aiConditionScore: output.condition_score,
        aiAuthenticityPct: authenticityPct,
      },
    });
    // Rolls the check back too: a completed check always belongs to a published listing.
    if (!published) throw new Error('listing changed under its lock');
    return 'published';
  });
}

/** After a failed attempt: back to the queue, or to a person once the attempts are used up. */
async function saveFailure(
  delivery: Delivery,
  { aiCheckId, listingId }: AiCheckMessage,
  attempt: number,
): Promise<AiCheckOutcome> {
  const delay = RETRY_DELAYS_SECONDS[attempt - 1];
  if (delay === undefined) {
    await giveUpCheck(delivery, { aiCheckId, listingId });
    return DONE;
  }
  const { count } = await withSystemContext(delivery.prisma, (tx) =>
    tx.aiCheck.updateMany({
      where: { id: aiCheckId, listingId, status: 'running' },
      data: { status: 'queued' },
    }),
  );
  if (count === 0) return DONE;
  await announceCheck(delivery, aiCheckId);
  return { retryAfterSeconds: delay };
}

/** An unfinished check becomes the administrators' work (`ai_failed`); a finished one stays as it is. */
export async function giveUpCheck(
  delivery: Delivery,
  { aiCheckId, listingId }: AiCheckMessage,
): Promise<void> {
  const { count } = await withSystemContext(delivery.prisma, (tx) =>
    tx.aiCheck.updateMany({
      where: { id: aiCheckId, listingId, status: { in: ['queued', 'running'] } },
      data: { status: 'needs_review', reviewReason: 'ai_failed', completedAt: new Date() },
    }),
  );
  if (count === 0) return;
  log('error', { event: 'ai_check_gave_up', aiCheckId });
  await announceCheck(delivery, aiCheckId);
}

function countFilteredTexts(output: AiCheckOutput): number {
  return [output.summary_cs, ...output.angle_checks.map(({ note_cs }) => note_cs)].filter(
    (text) => text.trim() !== '' && publicAiText(text) === null,
  ).length;
}

export async function runAiCheck(deps: AiCheckDeps, message: AiCheckMessage): Promise<AiCheckOutcome> {
  const { prisma, delivery, bucket, model, config } = deps;
  const claimed = await claimCheck(prisma, message, config);
  if (!claimed) return DONE;
  await announceCheck(delivery, message.aiCheckId);

  // Neither photos nor anything the model said: only ids, numbers and codes (§ 13.5).
  const about = {
    aiCheckId: message.aiCheckId,
    aiMode: config.mode,
    modelVersion: config.modelVersion,
    attempt: claimed.attempt,
  };
  let calls = 0;
  const started = Date.now();
  try {
    const photos = await loadPhotos(bucket, claimed.photos);
    const output = await askModel(model, config.promptVersion, claimed.product, photos, () => {
      calls += 1;
    });
    const durationMs = Date.now() - started;
    const outcome = await saveResult(deps, message, { output, durationMs });
    log('info', { event: 'ai_calls', ...about, count: calls, outcome, durationMs });
    const filtered = countFilteredTexts(output);
    if (filtered > 0) log('info', { event: 'ai_text_filtered', ...about, count: filtered });
    if (outcome !== 'discarded') await announceCheck(delivery, message.aiCheckId);
    if (outcome === 'published') await announceListing(delivery, message.listingId);
    return DONE;
  } catch (error) {
    log('warn', {
      event: 'ai_calls',
      ...about,
      count: calls,
      outcome: 'failed',
      ...errorFields(error),
      durationMs: Date.now() - started,
    });
    return saveFailure(delivery, message, claimed.attempt);
  }
}
