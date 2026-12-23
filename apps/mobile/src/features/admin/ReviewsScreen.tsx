import type { AdminAiReviewItem } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatCzk, formatSize } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { useRefetchOnFocus } from '../../navigation/useRefetchOnFocus';
import { Badge } from '../../ui/Badge';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { CircleCheckIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { TitledScreen } from '../../ui/TitledScreen';
import { authenticityPercent } from '../listing-detail/ai-text';
import { Thumb } from '../sell/Thumb';
import { REASON_LABELS, waitingFor } from './labels';
import { useReviewQueue } from './useReviews';

const SKELETON_ROWS = [0, 1, 2, 3];

function ReviewRow({ review, onPress }: { review: AdminAiReviewItem; onPress: () => void }) {
  const colors = useColors();
  const { aiCheck, listing } = review;
  const { authenticityPct, conditionScore, reviewReason } = aiCheck;
  const name = `${listing.product.model} ${listing.product.colorway}`;
  const facts = [
    listing.sizeEu === null ? null : formatSize('EU', listing.sizeEu),
    listing.priceCzk === null ? null : formatCzk(listing.priceCzk),
  ].filter((fact) => fact !== null);
  const numbers =
    authenticityPct === null || conditionScore === null
      ? null
      : `AI: pravost ${authenticityPercent(authenticityPct)} % · stav ${conditionScore}/10`;
  const reason = reviewReason && REASON_LABELS[reviewReason];
  const waiting = waitingFor(aiCheck.completedAt ?? aiCheck.createdAt, new Date());
  return (
    <Pressable
      testID={`review-${aiCheck.id}`}
      accessibilityRole="button"
      accessibilityLabel={[name, ...facts, reason, numbers, waiting].filter(Boolean).join(', ')}
      onPress={onPress}
      style={{
        flexDirection: 'row',
        gap: spacing[3],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: colors.bg.raised,
      }}
    >
      <Thumb uri={listing.photos[0]?.thumbUrl ?? null} isPrivate />
      <View style={{ flex: 1, gap: spacing[1] }}>
        <Text variant="bodyStrong">{name}</Text>
        <Text variant="footnote" tone="secondary">
          {[...facts, waiting].join(' · ')}
        </Text>
        {numbers ? <Text variant="footnote">{numbers}</Text> : null}
        {reason ? <Badge tone={reviewReason === 'fake' ? 'danger' : 'warning'} label={reason} /> : null}
      </View>
    </Pressable>
  );
}

/** AD1 Ruční kontrola (design.md § 6.7). */
export function ReviewsScreen() {
  const router = useRouter();
  const { query, reviews } = useReviewQueue();
  useRefetchOnFocus(query.refetch);
  useRefreshErrorToast(query);

  const nothing = () => {
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (query.isPending) {
      return (
        <Skeleton testID="reviews-loading">
          <View style={{ gap: spacing[3] }}>
            {SKELETON_ROWS.map((row) => (
              <SkeletonBlock key={row} height={96} rounded="lg" />
            ))}
          </View>
        </Skeleton>
      );
    }
    return <EmptyState testID="reviews-empty" icon={CircleCheckIcon} title="Žádné inzeráty ke kontrole" />;
  };

  return (
    <TitledScreen title="Ruční kontrola" testID="admin-reviews-screen">
      <FlatList
        data={reviews}
        keyExtractor={({ aiCheck }) => aiCheck.id}
        contentContainerStyle={{ padding: layout.gutter, gap: spacing[3] }}
        refreshControl={
          <RefreshControl
            refreshing={query.isRefetching && !query.isFetchingNextPage}
            onRefresh={() => void query.refetch()}
          />
        }
        onEndReached={() => {
          if (query.hasNextPage && !query.isFetching) void query.fetchNextPage();
        }}
        ListEmptyComponent={nothing()}
        renderItem={({ item }) => (
          <ReviewRow
            review={item}
            onPress={() => {
              router.push({
                pathname: '/admin/reviews/[aiCheckId]',
                params: { aiCheckId: item.aiCheck.id },
              });
            }}
          />
        )}
      />
    </TitledScreen>
  );
}
