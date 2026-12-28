import { layout, spacing } from '@solecheck/design/tokens';
import { ScrollView } from 'react-native';
import { Text } from '../../ui/Text';

/** What «Čeká na převzetí» of U7 means. */
export function PendingSheet() {
  return (
    <ScrollView
      testID="pending-sheet"
      contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6], gap: spacing[4] }}
    >
      <Text variant="title2" accessibilityRole="header">
        Čeká na převzetí
      </Text>
      <Text>
        Peníze za prodej připíšeme, jakmile kupující potvrdí převzetí, nejpozději 14 dní po odeslání.
      </Text>
    </ScrollView>
  );
}
