import { Redirect, useLocalSearchParams } from 'expo-router';
import { OpenChatScreen } from '../../src/features/chat/OpenChatScreen';

/** On the way from «Napsat prodejci» to the conversation about `listingId`. */
export default function OpenChatRoute() {
  const { listingId } = useLocalSearchParams<{ listingId?: string }>();
  return listingId === undefined ? <Redirect href="/messages" /> : <OpenChatScreen listingId={listingId} />;
}
