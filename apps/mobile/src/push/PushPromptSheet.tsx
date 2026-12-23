import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ScrollView } from 'react-native';
import { useSession } from '../auth/session';
import { Button } from '../ui/Button';
import { Text } from '../ui/Text';
import { askForPush, registerPush, rememberAsked } from './notifications';

/** After what the question comes (design.md § 10.4). */
export type PushPromptReason = 'check' | 'chat';

const TITLES: Record<PushPromptReason, string> = {
  check: 'Chcete vědět, až AI dokončí kontrolu?',
  chat: 'Chcete vědět, až vám někdo odpoví?',
};

/** Asks in our own words before the system does, because the system asks only once. */
export function PushPromptSheet({ reason }: { reason: PushPromptReason }) {
  const router = useRouter();
  const { state } = useSession();
  const [asking, setAsking] = useState(false);

  async function allow() {
    setAsking(true);
    await rememberAsked();
    if ((await askForPush()) && state.status === 'signedIn') await registerPush(state.token);
    router.back();
  }

  return (
    <ScrollView
      testID="push-prompt"
      contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6], gap: spacing[4] }}
    >
      <Text variant="title2" accessibilityRole="header">
        {TITLES[reason]}
      </Text>
      <Text tone="secondary">Text zpráv se v oznámení nezobrazuje.</Text>
      <Button testID="push-allow" label="Povolit oznámení" loading={asking} onPress={() => void allow()} />
      <Button
        testID="push-later"
        label="Teď ne"
        variant="secondary"
        disabled={asking}
        onPress={() => {
          void rememberAsked();
          router.back();
        }}
      />
    </ScrollView>
  );
}
