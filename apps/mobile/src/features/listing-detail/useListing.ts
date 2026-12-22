import { useQuery } from '@tanstack/react-query';
import { ApiError } from '../../api/client';
import { fetchListing } from '../../api/catalog';
import { useSession } from '../../auth/session';

/**
 * `GET /listings/{id}` as the current visitor: the owner's answer differs
 * (`isOwn`, drafts), so one person's copy is never shown to another.
 */
export function useListing(id: string) {
  const session = useSession();
  const { state } = session;
  const visitor = state.status === 'signedIn' ? (state.user?.id ?? 'signedIn') : state.status;
  const query = useQuery({
    queryKey: ['listing', id, visitor],
    queryFn: () =>
      state.status === 'signedIn'
        ? session.withToken((token) => fetchListing(id, token))
        : fetchListing(id, null),
    enabled: state.status !== 'loading',
  });
  /** Gone, never published or somebody's draft: the API does not tell which. */
  const unavailable = query.error instanceof ApiError && query.error.status === 404;
  return { query, unavailable };
}
