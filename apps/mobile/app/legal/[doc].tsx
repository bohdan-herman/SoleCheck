import { useLocalSearchParams, useRouter } from 'expo-router';
import { FormScreen } from '../../src/ui/FormScreen';
import { Text } from '../../src/ui/Text';

const TITLES: Record<string, string> = {
  terms: 'Obchodní podmínky',
  privacy: 'Zásady ochrany osobních údajů',
};

/**
 * Placeholder of the legal texts (decisions.md D2-3): the customer delivers
 * them; the accepted version is `terms_version` (draft-1).
 */
export default function LegalRoute() {
  const router = useRouter();
  const { doc } = useLocalSearchParams<{ doc?: string }>();
  const title = (typeof doc === 'string' ? TITLES[doc] : undefined) ?? 'Právní informace';
  return (
    <FormScreen
      onClose={() => {
        router.back();
      }}
      testID="legal-screen"
    >
      <Text variant="title1" accessibilityRole="header">
        {title}
      </Text>
      <Text tone="secondary">Znění připravujeme. Zveřejníme ho před spuštěním služby.</Text>
    </FormScreen>
  );
}
