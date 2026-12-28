import { GuestGate } from '../../../src/features/auth/GuestGate';
import { PurchasesScreen } from '../../../src/features/orders/OrderLists';

/** U2 Moje nákupy. */
export default function PurchasesRoute() {
  return (
    <GuestGate title="Moje nákupy" reason="buy" testID="purchases-guest">
      <PurchasesScreen />
    </GuestGate>
  );
}
