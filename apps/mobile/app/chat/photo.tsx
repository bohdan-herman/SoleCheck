import { Redirect, useLocalSearchParams } from 'expo-router';
import { ChatPhotoScreen } from '../../src/features/chat/ChatPhotoScreen';

/** A photo from a message over the whole screen. */
export default function ChatPhotoRoute() {
  const { conversationId, messageId } = useLocalSearchParams<{
    conversationId?: string;
    messageId?: string;
  }>();
  if (conversationId === undefined || messageId === undefined) return <Redirect href="/messages" />;
  return <ChatPhotoScreen conversationId={conversationId} messageId={messageId} />;
}
