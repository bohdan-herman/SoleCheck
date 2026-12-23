import type { AiCheck } from '@solecheck/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { fetchAiChecks } from '../../api/selling';
import { useSession } from '../../auth/session';
import { useListing, visitorKey } from '../listing-detail/useListing';
import { MY_LISTINGS } from '../sell/useSelling';

export const POLL_MS = 5_000;

const OPEN: ReadonlySet<AiCheck['status']> = new Set(['queued', 'running', 'needs_review']);

const keyOf = (check: AiCheck | null | undefined) =>
  check ? `${check.id} ${check.status} ${check.attempts}` : null;

/**
 * The listing and its newest check, asked for every 5 s while the screen is
 * open and the check is not decided. The answer of the poll only says that
 * something has moved; what is shown comes with the listing.
 * `ai_check.updated` over the WebSocket refreshes both at once; the poll
 * stays, because an event may get lost (architecture.md § 4.2).
 */
export function useCheckResult(listingId: string) {
  const { state, withToken } = useSession();
  const client = useQueryClient();
  const { query, unavailable } = useListing(listingId);
  const { refetch } = query;
  const shown = query.data?.latestAiCheck;

  const checks = useQuery({
    queryKey: ['ai-checks', listingId, visitorKey(state)],
    queryFn: () => withToken((token) => fetchAiChecks(token, listingId)),
    enabled: Boolean(shown),
    refetchInterval: shown && OPEN.has(shown.status) ? POLL_MS : false,
  });

  const newest = keyOf(checks.data?.[0]);
  const moved = newest !== null && newest !== keyOf(shown);
  const { dataUpdatedAt } = checks;
  useEffect(() => {
    if (!moved) return;
    void refetch();
    void client.invalidateQueries({ queryKey: [MY_LISTINGS] });
    // Each answer that is ahead of the screen tries again, so a lost request does not leave it behind.
  }, [client, dataUpdatedAt, moved, refetch]);

  return { query, unavailable };
}
