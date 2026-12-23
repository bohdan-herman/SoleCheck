import { layout, radius, spacing } from '@solecheck/design/tokens';
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { useColors } from './theme';

const RADIO = 22;
const DOT = 12;

type Props = {
  label: string;
  detail: string;
  /** On the right, e.g. a price. */
  meta?: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
};

/** design.md § 8.13 `RadioCard`: an outlined card, the chosen one with a stronger outline and a filled radio. */
export function RadioCard({ label, detail, meta, selected, onPress, testID }: Props) {
  const colors = useColors();
  const outline = selected ? colors.text.primary : colors.border.default;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="radio"
      accessibilityLabel={[label, detail, meta].filter((part) => part !== undefined).join(', ')}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{
        minHeight: layout.buttonHeight.lg,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
        // The thicker outline of the chosen card takes its pixel from the padding, so nothing moves.
        padding: spacing[3] - (selected ? 1 : 0),
        borderWidth: selected ? 2 : 1,
        borderColor: outline,
        borderRadius: radius.lg,
        backgroundColor: colors.bg.raised,
      }}
    >
      <View
        style={{
          width: RADIO,
          height: RADIO,
          borderRadius: radius.full,
          borderWidth: 2,
          borderColor: selected ? colors.text.primary : colors.border.strong,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {selected ? (
          <View
            style={{
              width: DOT,
              height: DOT,
              borderRadius: radius.full,
              backgroundColor: colors.text.primary,
            }}
          />
        ) : null}
      </View>
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{label}</Text>
        <Text variant="footnote" tone="secondary">
          {detail}
        </Text>
      </View>
      {meta === undefined ? null : (
        <Text variant="footnote" tone="secondary">
          {meta}
        </Text>
      )}
    </Pressable>
  );
}
