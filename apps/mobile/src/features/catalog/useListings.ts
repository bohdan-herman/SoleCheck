import type { ListingCard, ListingPage } from '@solecheck/contracts';
import { useInfiniteQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useCallback, useMemo, useState } from 'react';
import { fetchListings } from '../../api/catalog';

/** A pair whose price changed while the user was scrolling can come twice; it is shown once. */
function uniqueCards(pages: readonly ListingPage[]): ListingCard[] {
  return [...new Map(pages.flatMap((page) => page.items).map((card) => [card.id, card])).values()];
}

/** The pages of `GET /listings` for one set of parameters (see `toSearchParams`). */
export function useListings(params: string) {
  const queryClient = useQueryClient();
  const queryKey = useMemo(() => ['listings', params], [params]);
  const query = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam }) => fetchListings(params, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const { data, refetch } = query;

  const [refreshing, setRefreshing] = useState(false);
  /** Pull-to-refresh: back to the first page, or every page scrolled so far would load again. */
  const refresh = useCallback(async (): Promise<unknown> => {
    setRefreshing(true);
    queryClient.setQueryData<InfiniteData<ListingPage, string | null>>(
      queryKey,
      (current) =>
        current && { pages: current.pages.slice(0, 1), pageParams: current.pageParams.slice(0, 1) },
    );
    const { error } = await refetch();
    setRefreshing(false);
    return error;
  }, [queryClient, queryKey, refetch]);

  const cards = useMemo(() => (data ? uniqueCards(data.pages) : []), [data]);
  // Only the first page carries the total.
  return { query, cards, total: data?.pages[0]?.total ?? null, refreshing, refresh };
}
