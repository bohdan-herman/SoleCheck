import { GuestGate } from '../../src/features/auth/GuestGate';
import { SellScreen } from '../../src/features/sell/SellScreen';

/** P0 Prodat; guests are invited to sign in. */
export default function SellTab() {
  return (
    <GuestGate title="Prodat" reason="sell" testID="sell-guest">
      <SellScreen />
    </GuestGate>
  );
}
