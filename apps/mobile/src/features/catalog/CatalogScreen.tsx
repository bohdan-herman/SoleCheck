import { ActivityIndicator, View } from 'react-native';
import { Button } from '../../ui/Button';
import { Screen } from '../../ui/Screen';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import { useServerHealth } from './useServerHealth';

/** C1 Katalog — for now only the server status (plan.md M0.7); the catalogue comes in M2.5. */
export function CatalogScreen() {
  const colors = useColors();
  const { state, reload } = useServerHealth();
  return (
    <Screen testID="catalog-screen">
      <Text variant="title1" accessibilityRole="header">
        Katalog
      </Text>
      {state.kind === 'loading' && (
        <View accessible accessibilityLabel="Načítání">
          <ActivityIndicator color={colors.text.primary} />
        </View>
      )}
      {state.kind === 'ok' && (
        <Text tone="success" testID="health-ok">
          Server je v pořádku ({state.health.env}, verze {state.health.version}).
        </Text>
      )}
      {state.kind === 'error' && (
        <View style={{ gap: 12 }}>
          <Text tone="danger" testID="health-error">
            {state.message}
          </Text>
          <Button label="Zkusit znovu" onPress={reload} size="md" />
        </View>
      )}
    </Screen>
  );
}
