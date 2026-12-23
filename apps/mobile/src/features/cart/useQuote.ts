import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { fetchQuote } from '../../api/checkout';
import { useSession } from '../../auth/session';
import type { CartItem } from '../../state/cart';
import { visitorKey } from '../listing-detail/useListing';

export const QUOTE = 'quote';

/** `POST /checkout/quote` for these pairs as the current visitor: a signed-in one also learns which are their own. */
export function useQuote(items: readonly CartItem[]) {
  const session = useSession();
  const { state } = session;
  const listingIds = items.map(({ listingId }) => listingId);
  return useQuery({
    queryKey: [QUOTE, visitorKey(state), listingIds],
    queryFn: () =>
      state.status === 'signedIn'
        ? session.withToken((token) => fetchQuote(token, listingIds))
        : fetchQuote(null, listingIds),
    enabled: state.status !== 'loading' && listingIds.length > 0,
    // Prices and reservations change under the buyer's hands.
    staleTime: 0,
    placeholderData: keepPreviousData,
  });
}
