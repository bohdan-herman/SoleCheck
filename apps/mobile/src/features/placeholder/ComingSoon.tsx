import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';

/** A tab whose content arrives with a later block of plan.md. */
export function ComingSoon({ title, testID }: { title: string; testID: string }) {
  return (
    <Screen testID={testID}>
      <Text variant="title1" accessibilityRole="header">
        {title}
      </Text>
      <Text tone="secondary">Připravujeme.</Text>
    </Screen>
  );
}
