import { useLocalSearchParams } from 'expo-router';
import { PushPromptSheet } from '../src/push/PushPromptSheet';

/** The question about notifications (design.md § 10.4), Android build only. */
export default function PushPrompt() {
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  return <PushPromptSheet reason={reason === 'chat' ? 'chat' : 'check'} />;
}
