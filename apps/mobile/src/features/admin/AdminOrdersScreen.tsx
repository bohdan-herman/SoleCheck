import type { OrderStatus } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { OrdersFilter } from '../../api/admin';
import { FilterChip } from '../../ui/Chip';
import { EmptyState } from '../../ui/EmptyState';
import { PackageOpenIcon } from '../../ui/icons';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { TitledScreen } from '../../ui/TitledScreen';
import { OrderFeed } from '../orders/OrderFeed';
import { OrderRow } from '../orders/OrderRow';
import { useAllOrders } from './useAdminOrders';

type Payment = 'paid' | 'refunded';

/** What was never paid is an abandoned cart, not an order (design.md § 6.8). */
const PAYMENTS: readonly { value: Payment; label: string }[] = [
  { value: 'paid', label: 'Zaplacené' },
  { value: 'refunded', label: 'Vrácené' },
];
/** Of a paid order; one with its money returned is always cancelled. */
const STATUSES: readonly { value: OrderStatus | null; label: string }[] = [
  { value: null, label: 'Vše' },
  { value: 'new', label: 'K odeslání' },
  { value: 'shipped', label: 'Odesláno' },
  { value: 'delivered', label: 'Doručeno' },
];

function Statuses({
  value,
  onChange,
}: {
  value: OrderStatus | null;
  onChange: (status: OrderStatus | null) => void;
}) {
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{
          gap: spacing[2],
          paddingHorizontal: layout.gutter,
          paddingTop: spacing[3],
        }}
      >
        {STATUSES.map((status) => (
          <FilterChip
            key={status.label}
            testID={`status-${status.value ?? 'all'}`}
            label={status.label}
            selected={status.value === value}
            onPress={() => {
              onChange(status.value);
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

function Orders({ filter }: { filter: OrdersFilter }) {
  const router = useRouter();
  const { query, orders } = useAllOrders(filter);
  return (
    <OrderFeed
      query={query}
      orders={orders}
      empty={<EmptyState testID="orders-empty" icon={PackageOpenIcon} title="Žádné objednávky" />}
      renderOrder={(order) => (
        <OrderRow
          order={order}
          title={order.displayNumber}
          details={[`${order.buyer.name} → ${order.seller.name}`]}
          hasThumbs={false}
          onPress={() => {
            router.push({ pathname: '/admin/orders/[orderId]', params: { orderId: order.id } });
          }}
        />
      )}
    />
  );
}

/** AD10 Objednávky (design.md § 6.7). */
export function AdminOrdersScreen() {
  const [paymentStatus, setPaymentStatus] = useState<Payment>('paid');
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const isPaid = paymentStatus === 'paid';
  const statuses = isPaid && status !== null ? [status] : [];
  return (
    <TitledScreen title="Objednávky" testID="admin-orders-screen">
      <View style={{ paddingHorizontal: layout.gutter, paddingTop: spacing[3] }}>
        <SegmentedControl
          options={PAYMENTS}
          value={paymentStatus}
          onChange={setPaymentStatus}
          label="Platba"
        />
      </View>
      {isPaid ? <Statuses value={status} onChange={setStatus} /> : null}
      <Orders key={[paymentStatus, ...statuses].join()} filter={{ paymentStatus, statuses }} />
    </TitledScreen>
  );
}
