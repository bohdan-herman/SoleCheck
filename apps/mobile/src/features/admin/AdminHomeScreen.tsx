import type { Badges } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatCount } from '@solecheck/domain';
import { useRouter, type Href } from 'expo-router';
import { useState } from 'react';
import { Pressable, RefreshControl, ScrollView, View } from 'react-native';
import { errorNotice } from '../../api/error-notice';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { CheckIcon } from '../../ui/icons';
import { SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { TitledScreen } from '../../ui/TitledScreen';
import { useBadgesQuery } from '../chat/useChat';

type Queues = NonNullable<Badges['adminQueues']>;
type TileInfo = {
  id: string;
  label: string;
  href: Href;
  /** What the tile counts, if anything; only a queue can be done with. */
  count?: { of: 'aiReviews' | 'reports' | 'payouts' | 'products'; isQueue: boolean };
};

const TILES: TileInfo[] = [
  {
    id: 'reviews',
    label: 'Ruční kontrola',
    href: '/admin/reviews',
    count: { of: 'aiReviews', isQueue: true },
  },
  {
    id: 'reports',
    label: 'Nahlášené zprávy',
    href: '/admin/reports',
    count: { of: 'reports', isQueue: true },
  },
  { id: 'payouts', label: 'Výplaty', href: '/admin/payouts', count: { of: 'payouts', isQueue: true } },
  { id: 'orders', label: 'Objednávky', href: '/admin/orders' },
  { id: 'users', label: 'Uživatelé', href: '/admin/users' },
  {
    id: 'products',
    label: 'Katalog modelů',
    href: '/admin/products',
    count: { of: 'products', isQueue: false },
  },
];

const ALL_DONE = 'Vše vyřízeno';
const TWO_COLUMNS = '45%';

function AllDone() {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[1] }}>
      <CheckIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={colors.success.text} />
      <View style={{ flexShrink: 1 }}>
        <Text variant="footnote" color={colors.success.text}>
          {ALL_DONE}
        </Text>
      </View>
    </View>
  );
}

/** Leads on also while its count is on the way or has not come. */
function Tile({ tile, queues, isLoading }: { tile: TileInfo; queues: Queues | null; isLoading: boolean }) {
  const colors = useColors();
  const router = useRouter();
  const { id, label, href, count } = tile;
  const waiting = count && queues ? queues[count.of] : null;
  const isDone = count?.isQueue === true && waiting === 0;
  const spoken = isDone ? ALL_DONE : waiting === null ? null : formatCount(waiting);
  return (
    <Pressable
      testID={`admin-${id}`}
      accessibilityRole="button"
      accessibilityLabel={spoken === null ? label : `${label}, ${spoken}`}
      onPress={() => {
        router.push(href);
      }}
      style={({ pressed }) => ({
        flexGrow: 1,
        flexBasis: TWO_COLUMNS,
        minHeight: layout.buttonHeight.lg * 2,
        borderRadius: radius.md,
        backgroundColor: pressed ? colors.bg.controlPressed : colors.bg.raised,
        padding: spacing[4],
        gap: spacing[2],
        justifyContent: 'space-between',
      })}
    >
      <Text>{label}</Text>
      {count && isLoading ? <SkeletonBlock width={spacing[8]} height={spacing[6]} /> : null}
      {isDone ? <AllDone /> : waiting === null ? null : <Text variant="title1">{formatCount(waiting)}</Text>}
    </Pressable>
  );
}

/** AD0 Administrace (design.md § 6.7): where the admin is needed, and the way there. */
export function AdminHomeScreen() {
  const query = useBadgesQuery();
  useRefreshErrorToast(query);
  // Only a pull shows the spinner; counts are asked for again quietly at other times.
  const [isPulled, setIsPulled] = useState(false);
  const queues = query.data?.adminQueues ?? null;
  const mismatches = queues?.ledgerMismatches ?? 0;

  async function pull() {
    setIsPulled(true);
    await query.refetch();
    setIsPulled(false);
  }

  return (
    <TitledScreen title="Administrace" testID="admin-home">
      <ScrollView
        contentContainerStyle={{ padding: layout.gutter, gap: spacing[4] }}
        refreshControl={<RefreshControl refreshing={isPulled} onRefresh={() => void pull()} />}
      >
        {query.isLoadingError ? (
          <Banner testID="admin-counts-error" tone="danger" text={errorNotice(query.error).text}>
            <Button label="Zkusit znovu" size="md" variant="secondary" onPress={() => void query.refetch()} />
          </Banner>
        ) : null}
        {mismatches > 0 ? (
          <Banner
            testID="admin-mismatches"
            tone="warning"
            text={`Nesrovnalosti v peněženkách: ${formatCount(mismatches)}`}
          />
        ) : null}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[3] }}>
          {TILES.map((tile) => (
            <Tile key={tile.id} tile={tile} queues={queues} isLoading={query.isPending} />
          ))}
        </View>
      </ScrollView>
    </TitledScreen>
  );
}
