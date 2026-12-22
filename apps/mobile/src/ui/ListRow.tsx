import { layout, radius, spacing } from '@solecheck/design/tokens';
import { Pressable, View } from 'react-native';
import { ChevronRightIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

type Props = { label: string; value?: string; onPress: () => void; danger?: boolean; testID?: string };

/** A tappable row of a grouped list (design.md U1): label, optional value, chevron. */
export function ListRow({ label, value, onPress, danger = false, testID }: Props) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}, ${value}` : label}
      style={({ pressed }) => ({
        minHeight: layout.buttonHeight.lg,
        borderRadius: radius.md,
        backgroundColor: pressed ? colors.bg.controlPressed : colors.bg.raised,
        paddingHorizontal: spacing[4],
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[2],
      })}
    >
      <View style={{ flex: 1 }}>
        <Text tone={danger ? 'danger' : 'primary'}>{label}</Text>
      </View>
      {value ? <Text tone="secondary">{value}</Text> : null}
      {danger ? null : (
        <ChevronRightIcon
          size={layout.iconSize.md}
          strokeWidth={layout.iconStroke}
          color={colors.text.tertiary}
        />
      )}
    </Pressable>
  );
}
