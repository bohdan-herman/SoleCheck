import { GuestGate } from '../../src/features/auth/GuestGate';
import { ComingSoon } from '../../src/features/placeholder/ComingSoon';

/** Zprávy — the tab itself arrives with plan.md M4.5; guests are invited to sign in. */
export default function MessagesTab() {
  return (
    <GuestGate title="Zprávy" reason="chat" testID="messages-guest">
      <ComingSoon title="Zprávy" testID="messages-screen" />
    </GuestGate>
  );
}
