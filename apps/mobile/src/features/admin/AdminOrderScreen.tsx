import type { Order } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { OrderFrame } from '../orders/OrderFrame';
import { nextStatus, STEP_LABELS } from './order-step';
import { useAnyOrder } from './useAdminOrders';

function Actions({ order }: { order: Order }) {
  const router = useRouter();
  const online = useOnline();
  const next = nextStatus(order);
  // Delivered, cancelled or never paid: nothing is up to an admin any more (D2-8).
  if (next === null) return null;
  const params = { orderId: order.id };
  return (
    <BottomBar
      testID="admin-order-actions"
      secondary={
        <Button
          testID="cancel-order"
          label="Zrušit a vrátit peníze"
          variant="danger"
          disabled={!online}
          onPress={() => {
            router.push({ pathname: '/admin/orders/[orderId]/cancel', params });
          }}
        />
      }
      primary={
        <Button
          testID="set-status"
          label={STEP_LABELS[next]}
          disabled={!online}
          onPress={() => {
            router.push({ pathname: '/admin/orders/[orderId]/status', params });
          }}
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

/** AD11 Detail objednávky (design.md § 6.7): as U3, with both sides. */
export function AdminOrderScreen({ orderId }: { orderId: string }) {
  return (
    <OrderFrame
      title="Detail objednávky"
      testID="admin-order"
      query={useAnyOrder(orderId)}
      people={({ buyer, seller }) => (
        <View style={{ gap: spacing[1] }}>
          <Text>{`Kupující ${buyer.name}`}</Text>
          <Text>{`Prodejce ${seller.name}`}</Text>
        </View>
      )}
      actions={(order) => <Actions order={order} />}
    />
  );
}
