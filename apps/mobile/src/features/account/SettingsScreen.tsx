import { layout, spacing } from '@solecheck/design/tokens';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Alert, Platform, ScrollView } from 'react-native';
import { useSession } from '../../auth/session';
import { pushSupported } from '../../push/notifications';
import { usePushSwitch } from '../../push/usePushSwitch';
import { usePreferences } from '../../state/preferences';
import { Group } from '../../ui/Group';
import { ListRow } from '../../ui/ListRow';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { SwitchRow } from '../../ui/SwitchRow';
import { Text } from '../../ui/Text';
import { TitledScreen } from '../../ui/TitledScreen';

const THEMES = [
  { value: 'system', label: 'Podle systému' },
  { value: 'light', label: 'Světlý' },
  { value: 'dark', label: 'Tmavý' },
] as const;

const SIZE_SYSTEMS = [
  { value: 'EU', label: 'EU' },
  { value: 'US', label: 'US' },
  { value: 'UK', label: 'UK' },
] as const;

/** The iPhone has only Expo Go, which has no pushes (design.md § 10.4). */
function PushSetting() {
  const { isOn, isBusy, change } = usePushSwitch();
  if (Platform.OS === 'ios') {
    return (
      <Text variant="footnote" tone="secondary">
        Na iPhonu se novinky zobrazí, když máte aplikaci otevřenou.
      </Text>
    );
  }
  return (
    <SwitchRow
      label="Push oznámení"
      value={isOn}
      disabled={isBusy || !pushSupported()}
      onChange={(next) => void change(next)}
      testID="settings-push"
    />
  );
}

/** U10 Nastavení (design.md § 6.6): how the app looks here, the legal texts and leaving. */
export function SettingsScreen() {
  const router = useRouter();
  const session = useSession();
  const theme = usePreferences((state) => state.theme);
  const sizeSystem = usePreferences((state) => state.sizeSystem);
  const changePreferences = usePreferences((state) => state.change);
  const isSignedIn = session.state.status === 'signedIn';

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
      <ScrollView contentContainerStyle={{ padding: layout.gutter, gap: spacing[6] }}>
        <Group title="Vzhled">
          <SegmentedControl
            label="Vzhled"
            options={THEMES}
            value={theme}
            onChange={(next) => {
              changePreferences({ theme: next });
            }}
          />
        </Group>
        <Group title="Velikosti">
          <SegmentedControl
            label="Velikosti"
            options={SIZE_SYSTEMS}
            value={sizeSystem}
            onChange={(next) => {
              changePreferences({ sizeSystem: next });
            }}
          />
        </Group>
        {isSignedIn ? (
          <Group title="Oznámení">
            <PushSetting />
          </Group>
        ) : null}
        <Group title="Právní informace">
          <ListRow
            label="Obchodní podmínky"
            onPress={() => {
              router.push('/legal/terms');
            }}
            testID="settings-terms"
          />
          <ListRow
            label="Zásady ochrany osobních údajů"
            onPress={() => {
              router.push('/legal/privacy');
            }}
            testID="settings-privacy"
          />
        </Group>
        {isSignedIn ? (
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
        <Text variant="footnote" tone="secondary" align="center" testID="settings-version">
          {`SoleCheck ${Constants.expoConfig?.version ?? ''}`.trim()}
        </Text>
      </ScrollView>
    </TitledScreen>
  );
}
