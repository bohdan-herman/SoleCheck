import { useRouter } from 'expo-router';
import { Text } from '../../ui/Text';

const LABELS = { terms: 'Obchodními podmínkami', privacy: 'Zásadami ochrany osobních údajů' } as const;

/** A legal document inside a sentence «… souhlasíte s …» (design.md § 6.1, A0 and A2). */
export function LegalLink({ doc }: { doc: keyof typeof LABELS }) {
  const router = useRouter();
  return (
    <Text
      variant="footnote"
      tone="link"
      underline
      accessibilityRole="link"
      onPress={() => {
        router.push(`/legal/${doc}`);
      }}
    >
      {LABELS[doc]}
    </Text>
  );
}
