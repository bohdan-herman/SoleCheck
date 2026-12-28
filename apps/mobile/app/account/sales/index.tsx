import { GuestGate } from '../../../src/features/auth/GuestGate';
import { SalesScreen } from '../../../src/features/orders/OrderLists';

/** U5 Moje prodeje. */
export default function SalesRoute() {
  return (
    <GuestGate title="Moje prodeje" reason="sell" testID="sales-guest">
      <SalesScreen />
    </GuestGate>
  );
}
