import { spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { useSession } from '../../auth/session';
import { Avatar } from '../../ui/Avatar';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { ListRow } from '../../ui/ListRow';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { SignInOptions } from '../auth/SignInOptions';

type Props = {
  /** «Pokračovat přes Google» for guests (M1.5). */
  google?: ReactNode;
  /** Rows of the «Účet» group that later tasks add (U9 in M1.6, U10 in M7). */
  accountRows?: ReactNode;
};

/**
 * U1 Účet (design.md § 6.6), the parts of block M1: guest sign-in, profile
 * header, the unverified-address banner and signing out. Purchases, sales,
 * wallet and administration rows arrive with their blocks.
 */
export function AccountScreen({ google, accountRows }: Props) {
  const router = useRouter();
  const session = useSession();
  const colors = useColors();
  const { state, user } = session;

  function confirmSignOut() {
    Alert.alert('Odhlásit se?', 'Na tomto zařízení budete odhlášeni.', [
      { text: 'Zrušit', style: 'cancel' },
      { text: 'Odhlásit se', style: 'destructive', onPress: () => void session.signOut() },
    ]);
  }

  return (
    <Screen testID="account-screen">
      <Text variant="title1" accessibilityRole="header">
        Účet
      </Text>
      {state.status === 'loading' ? (
        <View accessible accessibilityLabel="Načítání">
          <ActivityIndicator color={colors.text.primary} />
        </View>
      ) : null}
      {state.status === 'signedOut' ? <SignInOptions google={google} testID="account-guest" /> : null}
      {state.status === 'signedIn' && user === null ? (
        <View style={{ gap: spacing[3] }}>
          <Banner tone="warning" text="Profil se nepodařilo načíst." />
          <Button label="Zkusit znovu" size="md" onPress={() => void session.refresh()} />
        </View>
      ) : null}
      {user ? (
        <View style={{ gap: spacing[4] }}>
          <View style={{ flexDirection: 'row', gap: spacing[3], alignItems: 'center' }}>
            <Avatar name={user.name} />
            <View style={{ flex: 1 }}>
              <Text variant="title2">{user.name}</Text>
              <Text variant="footnote" tone="secondary">
                {user.email}
              </Text>
            </View>
          </View>
          {user.emailVerified ? null : (
            <Banner tone="warning" text="E-mail není ověřený" testID="account-unverified">
              <View style={{ alignItems: 'flex-start' }}>
                <Button
                  label="Ověřit"
                  size="md"
                  variant="secondary"
                  onPress={() => {
                    router.push('/verify-required');
                  }}
                />
              </View>
            </Banner>
          )}
          <View style={{ gap: spacing[2] }}>
            <Text variant="subhead" tone="secondary">
              Účet
            </Text>
            {accountRows}
            <ListRow label="Odhlásit se" danger onPress={confirmSignOut} testID="account-sign-out" />
          </View>
        </View>
      ) : null}
    </Screen>
  );
}
