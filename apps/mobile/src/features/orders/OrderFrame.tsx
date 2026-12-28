import type { Order } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import type { UseQueryResult } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { ApiError } from '../../api/client';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { useRefetchOnFocus } from '../../navigation/useRefetchOnFocus';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { EyeOffIcon, WifiOffIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { TitledScreen } from '../../ui/TitledScreen';
import { OrderFacts } from './OrderFacts';

type Props = {
  title: string;
  testID: string;
  query: UseQueryResult<Order>;
  people: (order: Order) => ReactNode;
  /** Under the facts, scrolled with them. */
  notes?: (order: Order) => ReactNode;
  /** The sticky bar. */
  actions: (order: Order) => ReactNode;
};

/** The detail of one order in all its states (design.md § 5). */
export function OrderFrame({ title, testID, query, people, notes, actions }: Props) {
  const router = useRouter();
  const online = useOnline();
  useRefetchOnFocus(query.refetch);
  useRefreshErrorToast(query);
  const { data: order, error } = query;

  const content = () => {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <EmptyState
          testID="order-gone"
          icon={EyeOffIcon}
          title="Tato položka už neexistuje"
          action={{
            label: 'Zpět',
            onPress: () => {
              if (router.canGoBack()) router.back();
              else router.dismissTo('/account');
            },
          }}
        />
      );
    }
    if (order) {
      return (
        <>
          <ScrollView
            testID="order"
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: layout.gutter, gap: spacing[5] }}
            refreshControl={
              <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />
            }
          >
            <OrderFacts order={order} people={people(order)} />
            {notes?.(order)}
          </ScrollView>
          {actions(order)}
        </>
      );
    }
    if (query.isError) return <ErrorState error={error} onRetry={() => void query.refetch()} />;
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return (
      <View style={{ padding: layout.gutter }}>
        <Skeleton testID="order-loading">
          <View style={{ gap: spacing[4] }}>
            <SkeletonBlock height={160} rounded="lg" />
            <SkeletonBlock height={96} rounded="lg" />
            <SkeletonBlock height={96} rounded="lg" />
          </View>
        </Skeleton>
      </View>
    );
  };

  return (
    <TitledScreen title={title} testID={testID} hasFooter>
      {content()}
    </TitledScreen>
  );
}
