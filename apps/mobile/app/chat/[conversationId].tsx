import { useLocalSearchParams } from 'expo-router';
import { ChatScreen } from '../../src/features/chat/ChatScreen';

/** M2 Chat. */
export default function ChatRoute() {
  const { conversationId } = useLocalSearchParams<{ conversationId: string }>();
  // Another conversation, e.g. from a notification, starts with an empty composer.
  return <ChatScreen key={conversationId} conversationId={conversationId} />;
}
