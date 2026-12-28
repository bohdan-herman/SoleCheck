import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { Alert, ScrollView } from 'react-native';
import { useSession } from '../../auth/session';
import { ListRow } from '../../ui/ListRow';
import { TitledScreen } from '../../ui/TitledScreen';

/** U10 Nastavení (design.md § 6.6). */
export function SettingsScreen() {
  const router = useRouter();
  const session = useSession();

  async function signOut() {
    await session.signOut();
    router.dismissTo('/account');
  }

  function confirmSignOut() {
    Alert.alert('Odhlásit se?', 'Pro nákup, prodej a zprávy se budete muset znovu přihlásit.', [
      { text: 'Zrušit', style: 'cancel' },
      { text: 'Odhlásit se', style: 'destructive', onPress: () => void signOut() },
    ]);
  }

  return (
    <TitledScreen title="Nastavení" testID="settings-screen">
      <ScrollView contentContainerStyle={{ padding: layout.gutter, gap: spacing[4] }}>
        {session.state.status === 'signedIn' ? (
          <>
            <ListRow label="Odhlásit se" danger onPress={confirmSignOut} testID="settings-sign-out" />
            <ListRow
              label="Smazat účet"
              danger
              onPress={() => {
                router.push('/account/delete');
              }}
              testID="settings-delete"
            />
          </>
        ) : null}
      </ScrollView>
    </TitledScreen>
  );
}
