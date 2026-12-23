import type { AdminReportItem, Message } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatDay, formatTime } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { Alert, ScrollView, View } from 'react-native';
import { ApiError } from '../../api/client';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Badge } from '../../ui/Badge';
import { Banner } from '../../ui/Banner';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { EyeOffIcon } from '../../ui/icons';
import { Photo } from '../../ui/Photo';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { TitledScreen } from '../../ui/TitledScreen';
import { HIDDEN_TEXT } from '../chat/Bubble';
import { REPORT_REASON_LABELS, REPORT_STATUS_LABELS, reportedAt } from './labels';
import { useReport, useResolution } from './useReports';

const PHOTO = 240;

type QuotedProps = { message: Message; author: string; isReported: boolean };

/** One message of the conversation: the reported one large, those around it in grey. */
function Quoted({ message, author, isReported }: QuotedProps) {
  const colors = useColors();
  const { id, body, imageUrl, isHidden, createdAt } = message;
  const date = new Date(createdAt);
  const tone = isReported ? 'primary' : 'secondary';
  return (
    <View
      testID={isReported ? 'reported-message' : `context-${id}`}
      style={{
        gap: spacing[1],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: isReported ? colors.bg.raised : 'transparent',
        ...(isReported ? { borderWidth: 1, borderColor: colors.border.strong } : {}),
      }}
    >
      <Text variant="caption" tone="secondary">
        {`${author} · ${formatDay(date, new Date())} ${formatTime(date)}`}
      </Text>
      {isHidden ? (
        <Text italic tone="secondary">
          {HIDDEN_TEXT}
        </Text>
      ) : null}
      {imageUrl === null ? null : (
        <View accessible accessibilityLabel="Fotka" style={{ width: PHOTO, maxWidth: '100%' }}>
          <Photo uri={imageUrl} aspectRatio={1} rounded="md" isPrivate />
        </View>
      )}
      {body === null ? null : (
        <Text variant={isReported ? 'title3' : 'callout'} tone={tone}>
          {body}
        </Text>
      )}
    </View>
  );
}

function Facts({ item }: { item: AdminReportItem }) {
  const { report, reporter, sender } = item;
  return (
    <View style={{ gap: spacing[2] }}>
      <Badge label={REPORT_REASON_LABELS[report.reason]} />
      {report.note ? <Text testID="report-note">{`„${report.note}“`}</Text> : null}
      <Text variant="footnote" tone="secondary">
        {`Nahlásil(a): ${reporter.name} · ${reportedAt(report.createdAt, new Date())}`}
      </Text>
      <Text variant="footnote" tone="secondary">
        {`Odesílatel: ${sender.name}`}
      </Text>
    </View>
  );
}

function Actions({ item }: { item: AdminReportItem }) {
  const online = useOnline();
  const { busy, resolve } = useResolution(item.report.id);
  const confirmHiding = () => {
    Alert.alert('Skrýt zprávu?', 'Zmizí oběma účastníkům konverzace. Tuto akci nelze vrátit.', [
      { text: 'Zrušit', style: 'cancel' },
      { text: 'Skrýt', style: 'destructive', onPress: () => void resolve('hide_message') },
    ]);
  };
  return (
    <BottomBar
      secondary={
        <Button
          testID="hide-message"
          label="Skrýt zprávu"
          variant="danger"
          disabled={!online || busy}
          onPress={confirmHiding}
        />
      }
      primary={
        <Button
          testID="resolve-report"
          label="Vyřešeno"
          loading={busy}
          disabled={!online}
          onPress={() => void resolve('resolve')}
        />
      }
    >
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
    </BottomBar>
  );
}

function Report({ item }: { item: AdminReportItem }) {
  const router = useRouter();
  const { report, message, context, sender, reporter } = item;
  // UUIDv7: the order of the ids is the order in which the messages were written.
  const messages = [...context, message].sort((a, b) => (a.id < b.id ? -1 : 1));
  return (
    <>
      <ScrollView
        testID="report"
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: layout.gutter, gap: spacing[4] }}
      >
        <Facts item={item} />
        <View style={{ gap: spacing[2] }}>
          {messages.map((entry) => (
            <Quoted
              key={entry.id}
              message={entry}
              author={entry.senderId === sender.id ? sender.name : reporter.name}
              isReported={entry.id === message.id}
            />
          ))}
        </View>
        <TextButton
          testID="report-listing"
          label="Zobrazit inzerát"
          onPress={() => {
            router.push({ pathname: '/listing/[id]', params: { id: item.listingId } });
          }}
        />
      </ScrollView>
      {report.status === 'open' ? (
        <Actions item={item} />
      ) : (
        <BottomBar testID="report-closed">
          <Banner tone="info" text={`Vyřízeno: ${REPORT_STATUS_LABELS[report.status]}.`} />
        </BottomBar>
      )}
    </>
  );
}

/** AD4 Detail hlášení (design.md § 6.7): the message and at most five on each side, nothing else of the chat. */
export function ReportScreen({ reportId }: { reportId: string }) {
  const query = useReport(reportId);
  const content = () => {
    if (query.data) return <Report item={query.data} />;
    if (query.error instanceof ApiError && query.error.status === 404) {
      return <EmptyState icon={EyeOffIcon} title="Tato položka už neexistuje" />;
    }
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    return (
      <View style={{ padding: layout.gutter }}>
        <Skeleton testID="report-loading">
          <View style={{ gap: spacing[4] }}>
            <SkeletonBlock height={80} rounded="lg" />
            <SkeletonBlock height={200} rounded="lg" />
          </View>
        </Skeleton>
      </View>
    );
  };
  return (
    <TitledScreen title="Detail hlášení" testID="admin-report" hasFooter>
      {content()}
    </TitledScreen>
  );
}
