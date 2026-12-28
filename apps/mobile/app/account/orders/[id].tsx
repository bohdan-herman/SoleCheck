import { useLocalSearchParams } from 'expo-router';
import { GuestGate } from '../../../src/features/auth/GuestGate';
import { OrderScreen } from '../../../src/features/orders/OrderScreen';

/** U3 Detail objednávky; a notification leads here also somebody who has signed out meanwhile. */
export default function PurchaseRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <GuestGate title="Detail objednávky" reason="buy" testID="purchase-guest">
      <OrderScreen orderId={id} side="buyer" />
    </GuestGate>
  );
}
