import { GuestGate } from '../../src/features/auth/GuestGate';
import { ConversationList } from '../../src/features/chat/ConversationList';

/** M1 Zprávy; guests are invited to sign in. */
export default function MessagesTab() {
  return (
    <GuestGate title="Zprávy" reason="chat" testID="messages-guest">
      <ConversationList />
    </GuestGate>
  );
}
