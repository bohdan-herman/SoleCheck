import { useLocalSearchParams } from 'expo-router';
import { GuestGate } from '../../../src/features/auth/GuestGate';
import { OrderScreen } from '../../../src/features/orders/OrderScreen';

/** U6 Detail prodeje; a notification leads here also somebody who has signed out meanwhile. */
export default function SaleRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <GuestGate title="Detail prodeje" reason="sell" testID="sale-guest">
      <OrderScreen orderId={id} side="seller" />
    </GuestGate>
  );
}
