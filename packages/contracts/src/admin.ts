import { z } from 'zod';
import { Message, MessageReport } from './chat.ts';
import { Cursor, cursorPage, Limit, PayoutStatus, ReportStatus, Uuid } from './common.ts';
import { freeText, listParam } from './query.ts';
import { AiCardDefect, AiCheck, ListingDetail, PublicUser } from './listings.ts';
import { Payout } from './wallet.ts';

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

/** An admin sees this many messages before and after a reported one, and no others (D2-13). */
export const REPORT_CONTEXT = 5;

/** `GET /admin/reports`, parsed from the URL. */
export const AdminReportsQuery = z.object({
  status: listParam(ReportStatus, ReportStatus.options.length).optional(),
  cursor: Cursor.optional(),
  limit: Limit,
});
export type AdminReportsQuery = z.output<typeof AdminReportsQuery>;

/** api.yaml `AdminReportItem`: the reported message and what stands around it, in the order it was written. */
export const AdminReportItem = z.object({
  report: MessageReport,
  message: Message,
  context: z.array(Message).max(2 * REPORT_CONTEXT),
  reporter: PublicUser,
  sender: PublicUser,
  listingId: Uuid,
});
export type AdminReportItem = z.infer<typeof AdminReportItem>;

export const AdminReportsPage = cursorPage(AdminReportItem);
export type AdminReportsPage = z.infer<typeof AdminReportsPage>;

/** `POST /admin/reports/{id}/resolve`: nothing to do, or the message disappears for both people. */
export const ResolveReportInput = z.strictObject({ action: z.enum(['resolve', 'hide_message']) });
export type ResolveReportInput = z.infer<typeof ResolveReportInput>;

/** `GET /admin/payouts`, parsed from the URL. */
export const AdminPayoutsQuery = z.object({
  status: listParam(PayoutStatus, PayoutStatus.options.length).optional(),
  cursor: Cursor.optional(),
  limit: Limit,
});
export type AdminPayoutsQuery = z.output<typeof AdminPayoutsQuery>;

/** api.yaml `AdminPayout`: whose it is and what they have left, but not the account number. */
export const AdminPayout = Payout.extend({
  user: PublicUser,
  accountHolder: z.string(),
  walletAvailableCzk: z.number().int(),
});
export type AdminPayout = z.infer<typeof AdminPayout>;

export const AdminPayoutsPage = cursorPage(AdminPayout);
export type AdminPayoutsPage = z.infer<typeof AdminPayoutsPage>;

/** `GET /admin/payouts/{id}/bank-details`: the whole number. Never kept anywhere, on either side. */
export const PayoutBankDetails = z.object({ iban: z.string(), accountHolder: z.string() });
export type PayoutBankDetails = z.infer<typeof PayoutBankDetails>;

export const BANK_REFERENCE_MAX = 100;
export const PAYOUT_REASON_MAX = 300;

/** `POST /admin/payouts/{id}/decision`. The owner reads both the reference and the reason. */
export const DecidePayoutInput = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('approve') }),
  z.strictObject({
    action: z.literal('mark_paid'),
    bankReference: freeText(BANK_REFERENCE_MAX).optional(),
  }),
  z.strictObject({
    action: z.literal('reject'),
    reason: freeText(PAYOUT_REASON_MAX).pipe(z.string()),
  }),
]);
export type DecidePayoutInput = z.input<typeof DecidePayoutInput>;
