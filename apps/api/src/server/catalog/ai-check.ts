import {
  AiAngleCheck,
  AiDefect,
  AiReviewReason,
  type AiCardDefect,
  type AiCardPublic,
  type AiCheck,
  type AiCheckStatus,
} from '@solecheck/contracts';
import { z } from 'zod';
import type { AiCheck as AiCheckRow } from '../../generated/prisma/client.ts';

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

function defectsOf(check: AiCheckData): AiCardDefect[] {
  return z
    .array(AiDefect)
    .parse(check.defects)
    .map(({ label_cs, ...defect }) => ({ ...defect, labelCs: label_cs }));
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
    defects: defectsOf(check),
    summaryCs: Details.parse(check.details)?.summary_cs ?? null,
    reviewedByHuman: check.status === 'reviewed',
    modelVersion: check.modelVersion,
    checkedAt: (check.reviewedAt ?? check.completedAt ?? check.createdAt).toISOString(),
  };
}

const UNDECIDED: readonly AiCheckStatus[] = ['queued', 'running', 'needs_review'];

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
  if (!isAdmin && UNDECIDED.includes(check.status)) {
    return {
      ...base,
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
    defects: defectsOf(check),
    angleChecks: (details?.angle_checks ?? []).map(({ note_cs, ...angle }) => ({
      ...angle,
      noteCs: note_cs,
    })),
    labelSkuRead: details?.label_sku_read ?? null,
    summaryCs: details?.summary_cs ?? null,
    reviewReason: AiReviewReason.nullable().parse(check.reviewReason),
    reviewNote: check.reviewNote,
    reviewedByHuman: check.status === 'reviewed',
    durationMs: check.durationMs,
    completedAt: check.completedAt?.toISOString() ?? null,
  };
}
