import { layout, spacing } from '@solecheck/design/tokens';
import { View } from 'react-native';
import { VerifyEmailForm } from '../src/features/auth/VerifyEmailForm';

/** A6 Ověřte e-mail: the gate sheet before selling, chat and checkout (design.md § 3.3). */
export default function VerifyRequiredSheet() {
  return (
    <View style={{ padding: layout.gutter, paddingTop: spacing[6] }}>
      <VerifyEmailForm mode="gate" />
    </View>
  );
}
