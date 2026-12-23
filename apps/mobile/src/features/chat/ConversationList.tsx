import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { FlatList, RefreshControl, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { useRefetchOnFocus } from '../../navigation/useRefetchOnFocus';
import { useOnline } from '../../net/online';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { MessageCircleIcon, WifiOffIcon } from '../../ui/icons';
import { OfflineBanner } from '../../ui/OfflineBanner';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { ConversationRow } from './ConversationRow';
import { useConversations } from './useChat';

const SKELETON_ROWS = [0, 1, 2, 3, 4];

/** M1 Zprávy (design.md § 6.4). */
export function ConversationList() {
  const colors = useColors();
  const router = useRouter();
  const online = useOnline();
  const { query, conversations } = useConversations();
  useRefetchOnFocus(query.refetch);
  useRefreshErrorToast(query);
  const now = new Date();

  const nothing = () => {
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (query.data) {
      return (
        <EmptyState
          testID="messages-empty"
          icon={MessageCircleIcon}
          title="Zatím žádné zprávy"
          text="Napište prodejci přímo z detailu inzerátu."
          action={{
            label: 'Procházet katalog',
            onPress: () => {
              router.navigate('/');
            },
          }}
        />
      );
    }
    if (!online) return <EmptyState icon={WifiOffIcon} title="Zprávy se načtou, až budete online." />;
    return (
      <Skeleton testID="messages-loading">
        <View style={{ gap: spacing[3] }}>
          {SKELETON_ROWS.map((row) => (
            <SkeletonBlock key={row} height={72} rounded="lg" />
          ))}
        </View>
      </Skeleton>
    );
  };

  return (
    <SafeAreaView
      testID="messages-screen"
      edges={['top']}
      style={{ flex: 1, backgroundColor: colors.bg.canvas }}
    >
      <OfflineBanner />
      <FlatList
        data={conversations}
        keyExtractor={({ id }) => id}
        contentContainerStyle={{ padding: layout.gutter, gap: spacing[3] }}
        ListHeaderComponent={
          <Text variant="title1" accessibilityRole="header">
            Zprávy
          </Text>
        }
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching && !query.isFetchingNextPage}
            onRefresh={() => void query.refetch()}
          />
        }
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetching && !query.isFetchNextPageError)
            void query.fetchNextPage();
        }}
        ListEmptyComponent={nothing()}
        ListFooterComponent={
          query.isFetchNextPageError ? (
            <TextButton label="Zkusit znovu" onPress={() => void query.fetchNextPage()} />
          ) : undefined
        }
        renderItem={({ item }) => (
          <ConversationRow
            conversation={item}
            now={now}
            onPress={() => {
              router.push({ pathname: '/chat/[conversationId]', params: { conversationId: item.id } });
            }}
          />
        )}
      />
    </SafeAreaView>
  );
}
