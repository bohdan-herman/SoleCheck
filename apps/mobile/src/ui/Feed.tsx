import { layout, spacing } from '@solecheck/design/tokens';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useRefreshErrorToast } from '../api/useRefreshErrorToast';
import { useRefetchOnFocus } from '../navigation/useRefetchOnFocus';
import { OFFLINE_HINT, useOnline } from '../net/online';
import { EmptyState, ErrorState } from './EmptyState';
import { WifiOffIcon } from './icons';
import { Skeleton, SkeletonBlock } from './Skeleton';
import { TextButton } from './TextButton';

const SKELETON_ROWS = [0, 1, 2, 3];

type Props<Item> = {
  query: UseInfiniteQueryResult<InfiniteData<{ items: Item[]; nextCursor: string | null }, string | null>>;
  items: readonly Item[];
  /** When there is really nothing. */
  empty: ReactElement;
  renderItem: (item: Item) => ReactElement;
  /** Above the list, scrolled with it. */
  header?: ReactElement;
  /** Pulled down: also what is in the header has to be asked for again. */
  onRefresh?: () => void;
};

/** A list in all its states (design.md § 5), page after page. */
export function Feed<Item extends { id: string }>({
  query,
  items,
  empty,
  renderItem,
  header,
  onRefresh,
}: Props<Item>) {
  const online = useOnline();
  useRefetchOnFocus(query.refetch);
  useRefreshErrorToast(query);

  const nothing = () => {
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (query.data) return empty;
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return (
      <Skeleton testID="feed-loading">
        <View style={{ gap: spacing[3] }}>
          {SKELETON_ROWS.map((row) => (
            <SkeletonBlock key={row} height={112} rounded="lg" />
          ))}
        </View>
      </Skeleton>
    );
  };

  return (
    <FlatList
      data={items}
      keyExtractor={({ id }) => id}
      contentContainerStyle={{ padding: layout.gutter, gap: spacing[3] }}
      refreshControl={
        <RefreshControl
          refreshing={query.isRefetching && !query.isFetchingNextPage}
          onRefresh={() => {
            void query.refetch();
            onRefresh?.();
          }}
        />
      }
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetching && !query.isFetchNextPageError) void query.fetchNextPage();
      }}
      ListHeaderComponent={header}
      ListEmptyComponent={nothing()}
      ListFooterComponent={
        query.isFetchNextPageError ? (
          <TextButton label="Zkusit znovu" onPress={() => void query.fetchNextPage()} />
        ) : undefined
      }
      renderItem={({ item }) => renderItem(item)}
    />
  );
}
