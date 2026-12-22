import { useQuery } from '@tanstack/react-query';
import { ApiError } from '../../api/client';
import { fetchListing } from '../../api/catalog';
import { useSession, type SessionState } from '../../auth/session';

/** Whose answer it is: one person's copy is never shown to another. */
export function visitorKey(state: SessionState): string {
  return state.status === 'signedIn' ? (state.user?.id ?? 'signedIn') : state.status;
}

export function listingKey(id: string, visitor: string) {
  return ['listing', id, visitor] as const;
}

/**
 * `GET /listings/{id}` as the current visitor: the owner's answer differs
 * (`isOwn`, drafts).
 */
export function useListing(id: string) {
  const session = useSession();
  const { state } = session;
  const query = useQuery({
    queryKey: listingKey(id, visitorKey(state)),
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
