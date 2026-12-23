import { AdminAiReviewItem, AdminAiReviewsPage, AiCheck, type AiReviewDecision } from '@solecheck/contracts';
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
