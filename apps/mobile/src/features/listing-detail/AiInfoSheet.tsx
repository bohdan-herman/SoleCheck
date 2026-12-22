import { layout, spacing } from '@solecheck/design/tokens';
import { ScrollView } from 'react-native';
import { Text } from '../../ui/Text';

/** The sheet «Jak funguje AI kontrola» (design.md § 8.6); the disclaimer waits for the operator's text (D2-3). */
export function AiInfoSheet() {
  return (
    <ScrollView
      testID="ai-info-sheet"
      contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6], gap: spacing[4] }}
    >
      <Text variant="title2" accessibilityRole="header">
        Jak funguje AI kontrola
      </Text>
      <Text>
        Prodejce nahraje 6 fotek: bok, špičku, patu, podrážku, štítek a krabici. AI z nich odhadne pravost a
        stav páru a vypíše viditelné vady.
      </Text>
      <Text>Když si AI není jistá, inzerát před zveřejněním zkontroluje náš tým.</Text>
      <Text variant="footnote" tone="secondary">
        Hodnocení AI je odhad z fotek, ne záruka pravosti. [Text upřesní provozovatel.]
      </Text>
    </ScrollView>
  );
}
