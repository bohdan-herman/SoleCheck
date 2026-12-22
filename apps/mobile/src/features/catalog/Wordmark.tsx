import { radius, spacing } from '@solecheck/design/tokens';
import { View } from 'react-native';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';

/** The brand mark «SoleCheck», the second half on lime (design.md C1). */
export function Wordmark() {
  const colors = useColors();
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel="SoleCheck"
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[0.5] }}
    >
      <Text variant="title2">Sole</Text>
      <View
        style={{
          backgroundColor: colors.accent.solid,
          borderRadius: radius.xs,
          paddingHorizontal: spacing[1],
        }}
      >
        <Text variant="title2" color={colors.accent.onSolid}>
          Check
        </Text>
      </View>
    </View>
  );
}
