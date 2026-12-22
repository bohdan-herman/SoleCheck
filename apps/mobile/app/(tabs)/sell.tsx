import { GuestGate } from '../../src/features/auth/GuestGate';
import { ComingSoon } from '../../src/features/placeholder/ComingSoon';

/** Prodat — the tab itself arrives with plan.md M3.3; guests are invited to sign in. */
export default function SellTab() {
  return (
    <GuestGate title="Prodat" reason="sell" testID="sell-guest">
      <ComingSoon title="Prodat" testID="sell-screen" />
    </GuestGate>
  );
}
