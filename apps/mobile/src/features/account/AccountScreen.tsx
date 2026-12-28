import { spacing } from '@solecheck/design/tokens';
import { formatCzk } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { ActivityIndicator, View } from 'react-native';
import { useSession } from '../../auth/session';
import { Avatar } from '../../ui/Avatar';
import type { BadgeTone } from '../../ui/Badge';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { Group } from '../../ui/Group';
import { ListRow } from '../../ui/ListRow';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { badgeSources } from '../../navigation/tabs';
import { SignInOptions } from '../auth/SignInOptions';
import { useBadges } from '../chat/useChat';
import { useWallet } from '../wallet/useWallet';

/** «2 k odeslání»; nothing when nothing waits. */
function waiting(count: number | undefined, what = '', tone: BadgeTone = 'neutral') {
  return count ? { label: `${count} ${what}`.trim(), tone } : null;
}

/**
 * U1 Účet (design.md § 6.6): guest sign-in, profile header, the
 * unverified-address banner, purchases, sales and the wallet, «Osobní údaje» (U9) and
 * «Nastavení» (U10).
 */
export function AccountScreen() {
  const router = useRouter();
  const session = useSession();
  const colors = useColors();
  const { state, user } = session;
  const badges = useBadges();
  const { data: wallet } = useWallet();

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
              {...(badges?.activeListings ? { value: String(badges.activeListings) } : {})}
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
          <Group title="Zprávy">
            <ListRow
              label="Konverzace"
              onPress={() => {
                router.navigate('/messages');
              }}
              testID="account-conversations"
            />
          </Group>
          {user.role === 'admin' ? (
            <Group title="Administrace">
              <ListRow
                label="Administrace"
                badge={waiting(badgeSources(badges).adminQueueTotal)}
                onPress={() => {
                  router.push('/admin');
                }}
                testID="account-admin"
              />
            </Group>
          ) : null}
          <Group title="Účet">
            <ListRow
              label="Osobní údaje"
              onPress={() => {
                router.push('/account/profile');
              }}
              testID="account-profile"
            />
            <ListRow
              label="Nastavení"
              onPress={() => {
                router.push('/account/settings');
              }}
              testID="account-settings"
            />
          </Group>
        </View>
      ) : null}
    </Screen>
  );
}
