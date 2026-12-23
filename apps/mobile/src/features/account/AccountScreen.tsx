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

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: spacing[2] }}>
      <Text variant="subhead" tone="secondary">
        {title}
      </Text>
      {children}
    </View>
  );
}

/**
 * U1 Účet (design.md § 6.6), the parts of blocks M1–M3: guest sign-in, profile
 * header, the unverified-address banner, «Osobní údaje» (U9) and signing out
 * (until U10 Nastavení takes it over in M7). Purchases, orders and wallet
 * rows arrive with their blocks.
 */
export function AccountScreen() {
  const router = useRouter();
  const session = useSession();
  const colors = useColors();
  const { state, user } = session;

  function confirmSignOut() {
    Alert.alert('Odhlásit se?', 'Pro nákup, prodej a zprávy se budete muset znovu přihlásit.', [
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
      {state.status === 'signedOut' ? <SignInOptions testID="account-guest" /> : null}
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
          <Group title="Prodej">
            <ListRow
              label="Moje inzeráty"
              onPress={() => {
                router.push('/account/listings');
              }}
              testID="account-listings"
            />
          </Group>
          {user.role === 'admin' ? (
            <ListRow
              label="Administrace"
              onPress={() => {
                router.push('/admin');
              }}
              testID="account-admin"
            />
          ) : null}
          <Group title="Účet">
            <ListRow
              label="Osobní údaje"
              onPress={() => {
                router.push('/account/profile');
              }}
              testID="account-profile"
            />
            <ListRow label="Odhlásit se" danger onPress={confirmSignOut} testID="account-sign-out" />
          </Group>
        </View>
      ) : null}
    </Screen>
  );
}
