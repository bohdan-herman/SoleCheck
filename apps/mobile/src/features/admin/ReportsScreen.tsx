import type { AdminReportItem } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { useRefetchOnFocus } from '../../navigation/useRefetchOnFocus';
import { Badge } from '../../ui/Badge';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { CircleCheckIcon } from '../../ui/icons';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { TitledScreen } from '../../ui/TitledScreen';
import { REPORT_REASON_LABELS, REPORT_STATUS_LABELS, reportedAt } from './labels';
import { useReports, type ReportTab } from './useReports';

const SKELETON_ROWS = [0, 1, 2, 3];
const TABS: readonly { value: ReportTab; label: string }[] = [
  { value: 'open', label: 'Otevřené' },
  { value: 'closed', label: 'Vyřízené' },
];

/** Its text, or what stands for it. */
function contentOf({ body, isHidden }: AdminReportItem['message']): string {
  return isHidden ? 'Zpráva byla skryta' : (body ?? 'Fotka');
}

function ReportRow({ item, onPress }: { item: AdminReportItem; onPress: () => void }) {
  const colors = useColors();
  const { report, message, sender } = item;
  const content = contentOf(message);
  const reason = REPORT_REASON_LABELS[report.reason];
  const status = report.status === 'open' ? null : REPORT_STATUS_LABELS[report.status];
  const facts = `${sender.name} · ${reportedAt(report.createdAt, new Date())}`;
  return (
    <Pressable
      testID={`report-${report.id}`}
      accessibilityRole="button"
      accessibilityLabel={[content, reason, status, facts].filter(Boolean).join(', ')}
      onPress={onPress}
      style={{
        gap: spacing[2],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: colors.bg.raised,
      }}
    >
      <Text variant="bodyStrong" numberOfLines={2}>
        {content}
      </Text>
      <Text variant="footnote" tone="secondary">
        {facts}
      </Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>
        <Badge label={reason} />
        {status ? <Badge label={status} /> : null}
      </View>
    </Pressable>
  );
}

function Reports({ tab }: { tab: ReportTab }) {
  const router = useRouter();
  const { query, reports, isLoading } = useReports(tab);
  useRefetchOnFocus(query.refetch);
  useRefreshErrorToast(query);

  const nothing = () => {
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (isLoading) {
      return (
        <Skeleton testID="reports-loading">
          <View style={{ gap: spacing[3] }}>
            {SKELETON_ROWS.map((row) => (
              <SkeletonBlock key={row} height={96} rounded="lg" />
            ))}
          </View>
        </Skeleton>
      );
    }
    return (
      <EmptyState
        testID="reports-empty"
        icon={CircleCheckIcon}
        title={tab === 'open' ? 'Žádné otevřené hlášení' : 'Žádné vyřízené hlášení'}
      />
    );
  };

  return (
    <FlatList
      data={reports}
      keyExtractor={({ report }) => report.id}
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
        query.isFetchNextPageError && reports.length > 0 ? (
          <TextButton label="Zkusit znovu" onPress={() => void query.fetchNextPage()} />
        ) : undefined
      }
      renderItem={({ item }) => (
        <ReportRow
          item={item}
          onPress={() => {
            router.push({ pathname: '/admin/reports/[reportId]', params: { reportId: item.report.id } });
          }}
        />
      )}
    />
  );
}

/** AD3 Nahlášené zprávy (design.md § 6.7). */
export function ReportsScreen() {
  const [tab, setTab] = useState<ReportTab>('open');
  return (
    <TitledScreen title="Nahlášené zprávy" testID="admin-reports-screen">
      <View style={{ paddingHorizontal: layout.gutter, paddingTop: spacing[3] }}>
        <SegmentedControl options={TABS} value={tab} onChange={setTab} label="Stav hlášení" />
      </View>
      <Reports key={tab} tab={tab} />
    </TitledScreen>
  );
}
