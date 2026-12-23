import { z } from 'zod';
import { Cursor, cursorPage, Limit } from './common.ts';
import { AiCardDefect, AiCheck, ListingDetail, PublicUser } from './listings.ts';

/** `GET /admin/ai-reviews`, parsed from the URL. */
export const AdminAiReviewsQuery = z.object({ cursor: Cursor.optional(), limit: Limit });
export type AdminAiReviewsQuery = z.output<typeof AdminAiReviewsQuery>;

/** api.yaml `AdminAiReviewItem`: everything a person needs to decide about one check. */
export const AdminAiReviewItem = z.object({
  aiCheck: AiCheck.extend({ rawOutput: z.record(z.string(), z.unknown()).nullable().optional() }),
  listing: ListingDetail,
  seller: PublicUser,
  sellerStats: z.object({ listings: z.number().int(), rejected: z.number().int() }),
});
export type AdminAiReviewItem = z.infer<typeof AdminAiReviewItem>;

export const AdminAiReviewsPage = cursorPage(AdminAiReviewItem);
export type AdminAiReviewsPage = z.infer<typeof AdminAiReviewsPage>;

export const REVIEW_NOTE_MAX = 1000;
export const MAX_DEFECTS = 12;

/**
 * `POST /admin/ai-reviews/{id}/decision`. The numbers and defects correct the
 * AI on approval; a rejection needs the reason its seller will read.
 */
export const AiReviewDecision = z
  .strictObject({
    decision: z.enum(['approve', 'reject']),
    authenticityPct: z.number().min(0).max(100).optional(),
    conditionScore: z.number().int().min(1).max(10).optional(),
    defects: z.array(AiCardDefect).max(MAX_DEFECTS).optional(),
    note: z.string().trim().max(REVIEW_NOTE_MAX).optional(),
  })
  .refine(({ decision, note }) => decision === 'approve' || Boolean(note), {
    path: ['note'],
    error: 'a rejection needs a reason',
  });
export type AiReviewDecision = z.output<typeof AiReviewDecision>;
