import type { AiCheck } from '@solecheck/contracts';
import {
  type AdminAiReviewItem,
  type AdminAiReviewsPage,
  type AdminAiReviewsQuery,
  type AiReviewDecision,
  type PublicUser,
} from '@solecheck/contracts';
import { z } from 'zod';
import { Prisma } from '../../generated/prisma/client.ts';
import { toAiCheck, type AiCheckData } from '../catalog/ai-check.ts';
import { decodeCursor, encodeCursor, queryFingerprint } from '../catalog/cursor.ts';
import {
  DETAIL_INCLUDE,
  getListingDetail,
  otherSizesOf,
  toListingDetail,
  type DetailContext,
} from '../catalog/listing-detail.ts';
import { getPublicProfiles } from '../catalog/public-profile.ts';
import { whereAll } from '../catalog/sql.ts';
import type { Tx } from '../db/request-context.ts';
import { transitionListing } from '../listings/transition.ts';
import { ApiError } from '../security/errors.ts';
import { writeAudit } from './audit.ts';

/** Checks the rules of § 9.4 have left to a person (architecture.md § 9.5). Routes let only admins in. */
const REVIEW = 'ai_check.review';

type SellerStats = AdminAiReviewItem['sellerStats'];
const StatsRow = z.object({
  sellerId: z.uuid(),
  listings: z.number().int(),
  rejected: z.number().int(),
});

/**
 * How many listings each seller has, and how many were ever rejected. The
 * latter comes from the audit log: a rejected listing can be deleted or made a
 * draft again, the decision about it stays.
 */
async function sellerStats(tx: Tx, sellerIds: readonly string[]): Promise<ReadonlyMap<string, SellerStats>> {
  const rows = z.array(StatsRow).parse(
    await tx.$queryRaw`
      select s.id as "sellerId",
             (select count(*)::int from public.listings l where l.seller_id = s.id) as listings,
             coalesce(r.rejected, 0) as rejected
      from unnest(${[...new Set(sellerIds)]}::uuid[]) as s(id)
      left join (
        select a.data->>'sellerId' as seller_id, count(distinct a.data->>'listingId')::int as rejected
        from public.audit_log a
        -- In these words, so that audit_log_ai_rejections_idx (0006) can be used.
        where a.action = 'ai_check.review' and a.data->>'decision' = 'reject'
        group by 1
      ) r on r.seller_id = s.id::text`,
  );
  return new Map(rows.map(({ sellerId, ...stats }) => [sellerId, stats]));
}

const RawOutput = z.record(z.string(), z.unknown()).nullable();

function toItem(
  check: AiCheckData & { rawOutput: Prisma.JsonValue },
  listing: AdminAiReviewItem['listing'],
  stats: ReadonlyMap<string, SellerStats>,
): AdminAiReviewItem {
  const { seller } = listing;
  return {
    aiCheck: { ...toAiCheck(check, true), rawOutput: RawOutput.parse(check.rawOutput) },
    listing,
    seller,
    sellerStats: stats.get(seller.id) ?? { listings: 0, rejected: 0 },
  };
}

/** Microseconds matter, as in every keyset of ours. */
const Timestamp = z.string().regex(/^20\d{2}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/);
const Position = z.object({ key: Timestamp.pipe(z.iso.datetime()), id: z.uuid() });

function profileOf(profiles: ReadonlyMap<string, PublicUser>, userId: string): PublicUser {
  const profile = profiles.get(userId);
  if (!profile) throw new Error('seller has no profile');
  return profile;
}

/** `GET /admin/ai-reviews`: what waits for a decision, the longest waiting first. */
export async function listAiReviews(
  tx: Tx,
  { actor, publicApiUrl }: DetailContext,
  query: AdminAiReviewsQuery,
): Promise<AdminAiReviewsPage> {
  const fingerprint = await queryFingerprint(query);
  // The words of the partial index `ai_checks_needs_review_idx`.
  const conditions = [Prisma.sql`status = 'needs_review'`];
  if (query.cursor !== undefined) {
    const at = decodeCursor(query.cursor, fingerprint, Position);
    conditions.push(Prisma.sql`(created_at, id) > (${at.key}::timestamptz, ${at.id}::uuid)`);
  }
  const keys = z.array(Position).parse(
    await tx.$queryRaw`
      select id, to_char(created_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as key
      from public.ai_checks ${whereAll(conditions)}
      order by created_at, id
      limit ${query.limit + 1}`,
  );
  const page = keys.slice(0, query.limit);
  const last = page.at(-1);
  const checks = await tx.aiCheck.findMany({
    where: { id: { in: page.map(({ id }) => id) } },
    include: { listing: { include: DETAIL_INCLUDE } },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const listings = checks.map(({ listing }) => listing);
  const sellerIds = listings.map(({ sellerId }) => sellerId);
  const otherSizes = await otherSizesOf(tx, listings);
  const profiles = await getPublicProfiles(tx, sellerIds);
  const stats = await sellerStats(tx, sellerIds);
  return {
    items: checks.map(({ listing, ...check }) =>
      toItem(
        check,
        toListingDetail(listing, {
          publicApiUrl,
          isOwn: actor.kind === 'user' && actor.userId === listing.sellerId,
          seller: profileOf(profiles, listing.sellerId),
          otherSizes: otherSizes.get(listing.id) ?? [],
          // While it waits, its listing cannot be submitted again: this one is the newest.
          latestAiCheck: toAiCheck(check, true),
        }),
        stats,
      ),
    ),
    nextCursor: last && keys.length > query.limit ? encodeCursor(fingerprint, last) : null,
  };
}

/** `GET /admin/ai-reviews/{id}`: any check, also one that has just been decided by somebody else. */
export async function getAiReview(tx: Tx, ctx: DetailContext, aiCheckId: string): Promise<AdminAiReviewItem> {
  const check = await tx.aiCheck.findUnique({ where: { id: aiCheckId } });
  if (!check) throw new ApiError(404, 'not_found');
  const listing = await getListingDetail(tx, ctx, check.listingId);
  return toItem(check, listing, await sellerStats(tx, [listing.seller.id]));
}

function alreadyDecided(): ApiError {
  return new ApiError(409, 'invalid_state', 'Tuto kontrolu už vyřídil jiný administrátor');
}

/** The listing's row lock first, like everywhere (server/ai/check.ts). */
async function lockReviewed(tx: Tx, aiCheckId: string) {
  const found = await tx.aiCheck.findUnique({ where: { id: aiCheckId }, select: { listingId: true } });
  if (!found) throw new ApiError(404, 'not_found');
  await tx.$queryRaw`select 1 from public.listings where id = ${found.listingId}::uuid for update`;
  const check = await tx.aiCheck.findUnique({
    where: { id: aiCheckId },
    include: { listing: { select: { id: true, sellerId: true, status: true, version: true } } },
  });
  // Its seller has deleted the listing between the two reads.
  if (!check) throw new ApiError(404, 'not_found');
  return check;
}

/** What an approval changes on the check: the admin's corrections over the numbers of the AI. */
function approvedResult(
  check: { authenticityPct: Prisma.Decimal | null; conditionScore: number | null },
  { authenticityPct, conditionScore, defects }: AiReviewDecision,
) {
  return {
    verdict: 'ok',
    authenticityPct: authenticityPct ?? check.authenticityPct?.toNumber() ?? null,
    conditionScore: conditionScore ?? check.conditionScore,
    ...(defects === undefined
      ? {}
      : { defects: defects.map(({ labelCs, ...defect }) => ({ ...defect, label_cs: labelCs })) }),
  } as const;
}

/**
 * needs_review → reviewed, with the listing to `active` or `rejected`
 * (§ 9.5). Both UPDATEs are conditional on what was read under the lock, so of
 * two administrators the second one gets 409.
 */
export async function decideAiReview(
  tx: Tx,
  adminId: string,
  aiCheckId: string,
  input: AiReviewDecision,
): Promise<AiCheck> {
  const { listing, ...check } = await lockReviewed(tx, aiCheckId);
  if (check.status !== 'needs_review' || listing.status !== 'checking') throw alreadyDecided();
  const approved = input.decision === 'approve';
  const result = approved ? approvedResult(check, input) : null;
  const now = new Date();
  const { count } = await tx.aiCheck.updateMany({
    where: { id: aiCheckId, status: 'needs_review' },
    data: {
      ...result,
      status: 'reviewed',
      reviewedBy: adminId,
      reviewedAt: now,
      reviewNote: input.note ? input.note : null,
    },
  });
  if (count === 0) throw alreadyDecided();

  // The badge in the catalogue goes with the AI card, which needs both numbers.
  const hasCard = result !== null && result.authenticityPct !== null && result.conditionScore !== null;
  const moved = await transitionListing(tx, {
    listing,
    to: approved ? 'active' : 'rejected',
    actor: 'admin',
    ...(approved
      ? {
          data: {
            publishedAt: now,
            currentAiCheckId: aiCheckId,
            aiConditionScore: hasCard ? result.conditionScore : null,
            aiAuthenticityPct: hasCard ? result.authenticityPct : null,
          },
        }
      : {}),
  });
  if (!moved) throw alreadyDecided();

  await writeAudit(tx, {
    actorId: adminId,
    action: REVIEW,
    targetType: 'ai_check',
    targetId: aiCheckId,
    // Not the note: it is free text and stays with the check.
    data: {
      decision: input.decision,
      listingId: listing.id,
      // Outlives the listing: `sellerStats` counts the rejections here.
      sellerId: listing.sellerId,
      reviewReason: check.reviewReason,
      corrected: (['authenticityPct', 'conditionScore', 'defects'] as const).filter(
        (field) => approved && input[field] !== undefined,
      ),
    },
  });
  return toAiCheck(await tx.aiCheck.findUniqueOrThrow({ where: { id: aiCheckId } }), true);
}
