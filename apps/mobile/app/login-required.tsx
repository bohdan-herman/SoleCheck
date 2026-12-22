import { layout, spacing } from '@solecheck/design/tokens';
import { useLocalSearchParams } from 'expo-router';
import { ScrollView } from 'react-native';
import { SignInOptions } from '../src/features/auth/SignInOptions';
import type { GateReason } from '../src/auth/pending-intent';

const REASONS = new Set<string>(['buy', 'chat', 'sell']);

/** A0 Přihlaste se: the gate sheet for guests (design.md § 3.3). */
export default function LoginRequiredSheet() {
  const { reason } = useLocalSearchParams<{ reason?: string }>();
  const gateReason = typeof reason === 'string' && REASONS.has(reason) ? (reason as GateReason) : null;
  return (
    <ScrollView contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6] }}>
      <SignInOptions title="Přihlaste se" reason={gateReason} testID="login-required" />
    </ScrollView>
  );
}
