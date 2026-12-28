import type { Order, OrdersPage } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import type { InfiniteData, UseInfiniteQueryResult } from '@tanstack/react-query';
import type { ReactElement } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { useRefetchOnFocus } from '../../navigation/useRefetchOnFocus';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { WifiOffIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { TextButton } from '../../ui/TextButton';

const SKELETON_ROWS = [0, 1, 2, 3];

type Props = {
  query: UseInfiniteQueryResult<InfiniteData<OrdersPage, string | null>>;
  orders: readonly Order[];
  /** When there is really nothing. */
  empty: ReactElement;
  renderOrder: (order: Order) => ReactElement;
};

/** A list of orders in all its states (design.md § 5), page after page. */
export function OrderFeed({ query, orders, empty, renderOrder }: Props) {
  const online = useOnline();
  useRefetchOnFocus(query.refetch);
  useRefreshErrorToast(query);

  const nothing = () => {
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (query.data) return empty;
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return (
      <Skeleton testID="orders-loading">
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
      data={orders}
      keyExtractor={({ id }) => id}
      contentContainerStyle={{ padding: layout.gutter, gap: spacing[3] }}
      refreshControl={
        <RefreshControl
          refreshing={query.isRefetching && !query.isFetchingNextPage}
          onRefresh={() => void query.refetch()}
        />
      }
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetching && !query.isFetchNextPageError) void query.fetchNextPage();
      }}
      ListEmptyComponent={nothing()}
      ListFooterComponent={
        query.isFetchNextPageError ? (
          <TextButton label="Zkusit znovu" onPress={() => void query.fetchNextPage()} />
        ) : undefined
      }
      renderItem={({ item }) => renderOrder(item)}
    />
  );
}
