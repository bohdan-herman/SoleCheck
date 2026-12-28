import { layout, spacing } from '@solecheck/design/tokens';
import type { UseQueryResult } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { RefreshControl, ScrollView, View } from 'react-native';
import { ApiError } from '../api/client';
import { useRefreshErrorToast } from '../api/useRefreshErrorToast';
import { useRefetchOnFocus } from '../navigation/useRefetchOnFocus';
import { OFFLINE_HINT, useOnline } from '../net/online';
import { EmptyState, ErrorState } from './EmptyState';
import { EyeOffIcon, WifiOffIcon } from './icons';
import { Skeleton, SkeletonBlock } from './Skeleton';
import { TitledScreen } from './TitledScreen';

type Props<Item> = {
  title: string;
  testID: string;
  /** Names the content and its states: `{name}`, `{name}-loading`, `{name}-gone`. */
  name: string;
  query: UseQueryResult<Item>;
  children: (item: Item) => ReactNode;
  /** The sticky bar. */
  actions: (item: Item) => ReactNode;
};

/** The detail of one thing in all its states (design.md § 5). */
export function DetailFrame<Item>({ title, testID, name, query, children, actions }: Props<Item>) {
  const router = useRouter();
  const online = useOnline();
  useRefetchOnFocus(query.refetch);
  useRefreshErrorToast(query);
  const { data: item, error } = query;

  const content = () => {
    if (error instanceof ApiError && error.status === 404) {
      return (
        <EmptyState
          testID={`${name}-gone`}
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
    if (item) {
      return (
        <>
          <ScrollView
            testID={name}
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: layout.gutter, gap: spacing[5] }}
            refreshControl={
              <RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} />
            }
          >
            {children(item)}
          </ScrollView>
          {actions(item)}
        </>
      );
    }
    if (query.isError) return <ErrorState error={error} onRetry={() => void query.refetch()} />;
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return (
      <View style={{ padding: layout.gutter }}>
        <Skeleton testID={`${name}-loading`}>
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
