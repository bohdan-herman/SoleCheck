import type { Order, OrderStatus } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { formatDay, formatDaysAgo } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import { EmptyState } from '../../ui/EmptyState';
import { PackageOpenIcon } from '../../ui/icons';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { TitledScreen } from '../../ui/TitledScreen';
import { OrderFeed } from './OrderFeed';
import { OrderRow } from './OrderRow';
import { useOrders } from './useOrders';

type Segment = { value: string; label: string; statuses: readonly OrderStatus[]; empty: string };

const DONE: readonly OrderStatus[] = ['delivered', 'cancelled'];
const ON_THE_WAY: Segment = {
  value: 'active',
  label: 'Aktivní',
  statuses: ['new', 'shipped'],
  empty: 'Žádné aktivní nákupy',
};
const PURCHASES: readonly [Segment, ...Segment[]] = [
  ON_THE_WAY,
  { value: 'done', label: 'Dokončené', statuses: DONE, empty: 'Žádné dokončené nákupy' },
];
const SALES: readonly [Segment, ...Segment[]] = [
  { value: 'new', label: 'K odeslání', statuses: ['new'], empty: 'Nic nečeká na odeslání' },
  { value: 'shipped', label: 'Odeslané', statuses: ['shipped'], empty: 'Žádné odeslané páry' },
  { value: 'done', label: 'Dokončené', statuses: DONE, empty: 'Žádné dokončené prodeje' },
];

function useSegments(segments: readonly [Segment, ...Segment[]], label: string) {
  const [value, setValue] = useState(segments[0].value);
  const segment = segments.find((item) => item.value === value) ?? segments[0];
  const control = (
    <View style={{ paddingHorizontal: layout.gutter, paddingTop: spacing[3] }}>
      <SegmentedControl options={segments} value={segment.value} onChange={setValue} label={label} />
    </View>
  );
  return { segment, control };
}

/** «Zatím jste nic nekoupili» only to somebody who has bought nothing at all. */
function NoPurchases({ segment }: { segment: Segment }) {
  const router = useRouter();
  const [first, second] = PURCHASES;
  const other = segment === first ? second : first;
  const { query, orders } = useOrders('buyer', other?.statuses ?? []);
  const isFirst = query.data !== undefined && orders.length === 0;
  return (
    <EmptyState
      testID="orders-empty"
      icon={PackageOpenIcon}
      title={isFirst ? 'Zatím jste nic nekoupili' : segment.empty}
      action={{
        label: 'Procházet katalog',
        onPress: () => {
          router.dismissTo('/');
        },
      }}
    />
  );
}

function Purchases({ segment }: { segment: Segment }) {
  const router = useRouter();
  const { query, orders } = useOrders('buyer', segment.statuses);
  const now = new Date();
  return (
    <OrderFeed
      query={query}
      orders={orders}
      empty={<NoPurchases segment={segment} />}
      renderOrder={(order) => (
        <OrderRow
          order={order}
          title={`Objednávka ${order.displayNumber} · ${formatDay(new Date(order.createdAt), now)}`}
          details={[`Prodejce ${order.seller.name}`]}
          onPress={() => {
            router.push({ pathname: '/account/orders/[id]', params: { id: order.id } });
          }}
        />
      )}
    />
  );
}

/** U2 Moje nákupy (design.md § 6.6). */
export function PurchasesScreen() {
  const { segment, control } = useSegments(PURCHASES, 'Stav objednávek');
  return (
    <TitledScreen title="Moje nákupy" testID="purchases">
      {control}
      <Purchases key={segment.value} segment={segment} />
    </TitledScreen>
  );
}

function saleDetails({ buyer, paidAt, status }: Order, now: Date): string[] {
  const paid = paidAt && status === 'new' ? `zaplaceno ${formatDaysAgo(new Date(paidAt), now)}` : null;
  return [[buyer.name, paid].filter(Boolean).join(' · ')];
}

function Sales({ segment }: { segment: Segment }) {
  const router = useRouter();
  const { query, orders } = useOrders('seller', segment.statuses);
  const now = new Date();
  return (
    <OrderFeed
      query={query}
      orders={orders}
      empty={<EmptyState testID="orders-empty" icon={PackageOpenIcon} title={segment.empty} />}
      renderOrder={(order) => (
        <OrderRow
          order={order}
          title={order.items.map(({ title }) => title).join(', ')}
          details={saleDetails(order, now)}
          onPress={() => {
            router.push({ pathname: '/account/sales/[id]', params: { id: order.id } });
          }}
        />
      )}
    />
  );
}

/** U5 Moje prodeje (design.md § 6.6): only what has been paid. */
export function SalesScreen() {
  const { segment, control } = useSegments(SALES, 'Stav prodejů');
  return (
    <TitledScreen title="Moje prodeje" testID="sales">
      {control}
      <Sales key={segment.value} segment={segment} />
    </TitledScreen>
  );
}
