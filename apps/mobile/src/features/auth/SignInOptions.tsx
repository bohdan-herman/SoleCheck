import { spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import type { GateReason } from '../../auth/pending-intent';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';

const REASON_TEXT: Record<GateReason, string> = {
  buy: 'Přihlaste se, abyste mohli nakupovat.',
  chat: 'Přihlaste se, abyste mohli psát prodejcům.',
  sell: 'Přihlaste se, abyste mohli prodávat.',
};

export function reasonText(reason: string | undefined): string | null {
  return reason === 'buy' || reason === 'chat' || reason === 'sell' ? REASON_TEXT[reason] : null;
}

type Props = {
  /** Omitted where the screen has its own heading (the Účet tab). */
  title?: string;
  reason?: GateReason | null;
  /** «Pokračovat přes Google» (M1.5). */
  google?: ReactNode;
  testID?: string;
};

/**
 * The content of A0 and of the guest invitation in the Prodat, Zprávy and
 * Účet tabs (design.md § 3.3, U1): the same three ways in.
 */
export function SignInOptions({ title, reason, google, testID }: Props) {
  const router = useRouter();
  const online = useOnline();
  return (
    <View style={{ gap: spacing[4] }} testID={testID}>
      {title ? (
        <Text variant="title2" accessibilityRole="header">
          {title}
        </Text>
      ) : null}
      {reason ? (
        <Text variant="callout" tone="secondary">
          {REASON_TEXT[reason]}
        </Text>
      ) : null}
      {google}
      <Button
        label="Přihlásit se e-mailem"
        variant="secondary"
        onPress={() => {
          router.push('/auth');
        }}
        disabled={!online}
        testID="gate-email"
      />
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
      <View style={{ flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: spacing[1] }}>
        <Text variant="subhead" tone="secondary">
          Nemáte účet?
        </Text>
        <TextButton
          label="Vytvořit účet"
          onPress={() => {
            router.push('/auth/register');
          }}
          disabled={!online}
        />
      </View>
    </View>
  );
}
