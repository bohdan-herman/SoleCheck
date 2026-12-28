import { spacing } from '@solecheck/design/tokens';
import { formatCzk } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { ActivityIndicator, Alert, View } from 'react-native';
import { useSession } from '../../auth/session';
import { Avatar } from '../../ui/Avatar';
import type { BadgeTone } from '../../ui/Badge';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { ListRow } from '../../ui/ListRow';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { SignInOptions } from '../auth/SignInOptions';
import { useBadges } from '../chat/useChat';
import { useWallet } from '../wallet/useWallet';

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

/** «2 k odeslání»; nothing when nothing waits. */
function waiting(count: number | undefined, what: string, tone: BadgeTone = 'neutral') {
  return count ? { label: `${count} ${what}`, tone } : null;
}

/**
 * U1 Účet (design.md § 6.6): guest sign-in, profile header, the
 * unverified-address banner, purchases, sales and the wallet, «Osobní údaje» (U9) and
 * signing out (until U10 Nastavení takes it over in M7).
 */
export function AccountScreen() {
  const router = useRouter();
  const session = useSession();
  const colors = useColors();
  const { state, user } = session;
  const badges = useBadges();
  const { data: wallet } = useWallet();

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
          <Group title="Nákupy">
            <ListRow
              label="Moje nákupy"
              badge={waiting(badges?.ordersInTransit, 'na cestě')}
              onPress={() => {
                router.push('/account/orders');
              }}
              testID="account-orders"
            />
          </Group>
          <Group title="Prodej">
            <ListRow
              label="Moje inzeráty"
              onPress={() => {
                router.push('/account/listings');
              }}
              testID="account-listings"
            />
            <ListRow
              label="Moje prodeje"
              badge={waiting(badges?.salesToShip, 'k odeslání', 'warning')}
              onPress={() => {
                router.push('/account/sales');
              }}
              testID="account-sales"
            />
            <ListRow
              label="Peněženka"
              {...(wallet?.availableCzk ? { value: formatCzk(wallet.availableCzk) } : {})}
              onPress={() => {
                router.push('/account/wallet');
              }}
              testID="account-wallet"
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
