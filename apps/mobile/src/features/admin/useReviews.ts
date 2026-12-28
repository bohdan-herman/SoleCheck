import type { AdminAiReviewsPage, AiReviewDecision } from '@solecheck/contracts';
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { randomUUID } from 'expo-crypto';
import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { decideAiReview, fetchAiReview, fetchAiReviews } from '../../api/admin';
import { ApiError } from '../../api/client';
import { errorNotice } from '../../api/error-notice';
import { useSession } from '../../auth/session';
import { useToast } from '../../ui/Toast';
import { visitorKey } from '../listing-detail/useListing';

const QUEUE = 'ai-reviews';
const ALREADY_DECIDED = 'Tuto kontrolu už vyřídil jiný administrátor.';

/** What waits for a decision, the longest waiting first. */
export function useReviewQueue() {
  const { state, withToken } = useSession();
  const query = useInfiniteQuery({
    queryKey: [QUEUE, visitorKey(state)],
    queryFn: ({ pageParam }) => withToken((token) => fetchAiReviews(token, pageParam)),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  return { query, reviews: query.data?.pages.flatMap((page) => page.items) ?? [] };
}

export function useReview(aiCheckId: string) {
  const { state, withToken } = useSession();
  return useQuery({
    queryKey: ['ai-review', aiCheckId, visitorKey(state)],
    queryFn: () => withToken((token) => fetchAiReview(token, aiCheckId)),
  });
}

/** Sends a decision and goes on to the next check, or to the queue when there is none (design.md § 4.8). */
export function useDecision(aiCheckId: string) {
  const { state, withToken } = useSession();
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  /** The same decision sent again after a lost answer keeps its key; a changed one is a new request. */
  const attempt = useRef<{ body: string; key: string } | null>(null);

  async function backToQueue({ openNext }: { openNext: boolean }) {
    for (const queryKey of [['ai-review', aiCheckId], ['listing'], ['listings'], ['badges']]) {
      void client.invalidateQueries({ queryKey });
    }
    // `all`: the queue is under this screen, and the next check is chosen from it.
    await client.invalidateQueries({ queryKey: [QUEUE], refetchType: 'all' });
    const queue = client.getQueryData<InfiniteData<AdminAiReviewsPage>>([QUEUE, visitorKey(state)]);
    const next = queue?.pages.flatMap((page) => page.items).find(({ aiCheck }) => aiCheck.id !== aiCheckId);
    router.dismissTo('/admin/reviews');
    if (openNext && next) {
      router.push({ pathname: '/admin/reviews/[aiCheckId]', params: { aiCheckId: next.aiCheck.id } });
    }
  }

  async function decide(decision: AiReviewDecision): Promise<void> {
    const body = JSON.stringify(decision);
    if (attempt.current?.body !== body) attempt.current = { body, key: randomUUID() };
    const { key } = attempt.current;
    setBusy(true);
    try {
      await withToken((token) => decideAiReview(token, aiCheckId, decision, key));
      toast(decision.decision === 'approve' ? 'Inzerát je zveřejněný.' : 'Inzerát je zamítnutý.');
      await backToQueue({ openNext: true });
    } catch (error) {
      const isDecided = error instanceof ApiError && error.code === 'invalid_state';
      toast(isDecided ? ALREADY_DECIDED : errorNotice(error).text);
      if (isDecided) await backToQueue({ openNext: false });
    } finally {
      setBusy(false);
    }
  }

  return { busy, decide };
}
