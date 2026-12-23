import {
  AiAngleCheck,
  AiDefect,
  AiReviewReason,
  type AiCardDefect,
  type AiCardPublic,
  type AiCheck,
} from '@solecheck/contracts';
import { DEFECT_LABELS_CS, isDecidedAiCheck, publicAiText } from '@solecheck/domain';
import { z } from 'zod';
import type { AiCheck as AiCheckRow } from '../../generated/prisma/client.ts';
import type { Tx } from '../db/request-context.ts';
import { ApiError } from '../security/errors.ts';

/** `raw_output` is for the review tools only and never leaves through here. */
export type AiCheckData = Omit<AiCheckRow, 'rawOutput'>;

/** `ai_checks.details` (§ 5.6); every key may be missing, also in checks that failed. */
const Details = z
  .object({
    angle_checks: z.array(AiAngleCheck).optional(),
    label_sku_read: z.string().nullable().optional(),
    summary_cs: z.string().nullable().optional(),
  })
  .nullable();

/** The model's own words are for admins; everybody else reads the dictionary (§ 9.4). */
function defectsOf(check: AiCheckData, forAdmin: boolean): AiCardDefect[] {
  return z
    .array(AiDefect)
    .parse(check.defects)
    .map(({ label_cs, ...defect }) => ({
      ...defect,
      labelCs: forAdmin ? label_cs : DEFECT_LABELS_CS[defect.code],
    }));
}

type CheckDetails = z.infer<typeof Details>;

/**
 * The model's texts as everybody but admins may read them. After a person has
 * decided there are none: they describe the result as the AI saw it, and the
 * admin may have corrected the numbers and defects next to them.
 */
function publicTexts(check: AiCheckData, details: CheckDetails) {
  const show = (text: string | null | undefined) => (check.status === 'reviewed' ? null : publicAiText(text));
  return {
    summaryCs: show(details?.summary_cs),
    angleChecks: (details?.angle_checks ?? []).map(({ note_cs, ...angle }) => ({
      ...angle,
      noteCs: show(note_cs),
    })),
  };
}

function adminTexts(details: CheckDetails) {
  return {
    summaryCs: details?.summary_cs ?? null,
    angleChecks: (details?.angle_checks ?? []).map(({ note_cs, ...angle }) => ({
      ...angle,
      noteCs: note_cs,
    })),
  };
}

/**
 * The buyer's «AI karta». Null when the check has no complete result: an
 * admin may publish a pair whose automatic check failed, and then there is
 * nothing to show.
 */
export function toAiCard(check: AiCheckData | null): AiCardPublic | null {
  if (check?.authenticityPct == null || check.conditionScore === null || check.verdict === null) return null;
  return {
    aiCheckId: check.id,
    authenticityPct: check.authenticityPct.toNumber(),
    conditionScore: check.conditionScore,
    verdict: check.verdict,
    defects: defectsOf(check, false),
    summaryCs: publicTexts(check, Details.parse(check.details)).summaryCs,
    reviewedByHuman: check.status === 'reviewed',
    modelVersion: check.modelVersion,
    checkedAt: (check.reviewedAt ?? check.completedAt ?? check.createdAt).toISOString(),
  };
}

/** The check for its seller or an admin; the seller learns the result only once it is decided (D2-10). */
export function toAiCheck(check: AiCheckData, isAdmin: boolean): AiCheck {
  const base = {
    id: check.id,
    listingId: check.listingId,
    status: check.status,
    attempts: check.attempts,
    modelVersion: check.modelVersion,
    createdAt: check.createdAt.toISOString(),
  };
  if (!isAdmin && !isDecidedAiCheck(check.status)) {
    return {
      ...base,
      // Used-up attempts would tell that this one waits for a person because the AI failed.
      attempts: check.status === 'needs_review' ? 1 : check.attempts,
      authenticityPct: null,
      conditionScore: null,
      verdict: null,
      defects: [],
      angleChecks: [],
      labelSkuRead: null,
      summaryCs: null,
      reviewReason: null,
      reviewNote: null,
      reviewedByHuman: false,
      durationMs: null,
      completedAt: null,
    };
  }
  const details = Details.parse(check.details);
  return {
    ...base,
    authenticityPct: check.authenticityPct?.toNumber() ?? null,
    conditionScore: check.conditionScore,
    verdict: check.verdict,
    defects: defectsOf(check, isAdmin),
    ...(isAdmin ? adminTexts(details) : publicTexts(check, details)),
    labelSkuRead: details?.label_sku_read ?? null,
    reviewReason: AiReviewReason.nullable().parse(check.reviewReason),
    reviewNote: check.reviewNote,
    reviewedByHuman: check.status === 'reviewed',
    durationMs: check.durationMs,
    completedAt: check.completedAt?.toISOString() ?? null,
  };
}

/** More than any real listing has; the contract knows no pages here. */
const MAX_HISTORY = 100;

/** `GET /listings/{id}/ai-checks`, newest first: the seller's own listing, or any for an admin. */
export async function listAiChecks(
  tx: Tx,
  { userId, isAdmin }: { userId: string; isAdmin: boolean },
  listingId: string,
): Promise<AiCheck[]> {
  const listing = await tx.listing.findFirst({
    where: { id: listingId, ...(isAdmin ? {} : { sellerId: userId }) },
    select: { id: true },
  });
  if (!listing) throw new ApiError(404, 'not_found');
  const checks = await tx.aiCheck.findMany({
    where: { listingId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    omit: { rawOutput: true },
    take: MAX_HISTORY,
  });
  return checks.map((check) => toAiCheck(check, isAdmin));
}
