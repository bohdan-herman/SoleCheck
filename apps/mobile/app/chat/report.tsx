import { Redirect, useLocalSearchParams } from 'expo-router';
import { ReportSheet } from '../../src/features/chat/ReportSheet';

/** M3 Nahlásit zprávu, over the chat. */
export default function ReportRoute() {
  const { conversationId, messageId } = useLocalSearchParams<{
    conversationId?: string;
    messageId?: string;
  }>();
  if (conversationId === undefined || messageId === undefined) return <Redirect href="/messages" />;
  return <ReportSheet conversationId={conversationId} messageId={messageId} />;
}
