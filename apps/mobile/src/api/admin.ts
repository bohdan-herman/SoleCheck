import {
  AdminAiReviewItem,
  AdminAiReviewsPage,
  AdminReportItem,
  AdminReportsPage,
  AiCheck,
  MessageReport,
  type AiReviewDecision,
  type ReportStatus,
  type ResolveReportInput,
} from '@solecheck/contracts';
import { requestJson } from './client';

/** Admin operations of docs/api.yaml; the server checks the role with every request. */
export function fetchAiReviews(token: string, cursor: string | null): Promise<AdminAiReviewsPage> {
  const query = cursor === null ? '' : `?${new URLSearchParams({ cursor }).toString()}`;
  return requestJson(`/admin/ai-reviews${query}`, AdminAiReviewsPage, { token });
}

export function fetchAiReview(token: string, aiCheckId: string): Promise<AdminAiReviewItem> {
  return requestJson(`/admin/ai-reviews/${encodeURIComponent(aiCheckId)}`, AdminAiReviewItem, { token });
}

/** `idempotencyKey` stays the same when the same decision is sent again. */
export function decideAiReview(
  token: string,
  aiCheckId: string,
  decision: AiReviewDecision,
  idempotencyKey: string,
): Promise<AiCheck> {
  return requestJson(`/admin/ai-reviews/${encodeURIComponent(aiCheckId)}/decision`, AiCheck, {
    method: 'POST',
    token,
    body: decision,
    headers: { 'idempotency-key': idempotencyKey },
  });
}

/** Without a status all of them, the newest first; the open ones come as a queue. */
export function fetchReports(
  token: string,
  status: ReportStatus | null,
  cursor: string | null,
): Promise<AdminReportsPage> {
  const params = new URLSearchParams();
  if (status !== null) params.append('status', status);
  if (cursor !== null) params.append('cursor', cursor);
  const query = params.toString();
  return requestJson(`/admin/reports${query ? `?${query}` : ''}`, AdminReportsPage, { token });
}

export function fetchReport(token: string, reportId: string): Promise<AdminReportItem> {
  return requestJson(`/admin/reports/${encodeURIComponent(reportId)}`, AdminReportItem, { token });
}

/** Sending the same decision again returns what it has done. */
export function resolveReport(
  token: string,
  reportId: string,
  body: ResolveReportInput,
): Promise<MessageReport> {
  return requestJson(`/admin/reports/${encodeURIComponent(reportId)}/resolve`, MessageReport, {
    method: 'POST',
    token,
    body,
  });
}
