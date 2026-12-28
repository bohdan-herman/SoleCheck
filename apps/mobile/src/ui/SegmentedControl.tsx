import { elevation, radius, spacing } from '@solecheck/design/tokens';
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { useUiTheme } from './theme';
import { slopFor } from './touch';

const HEIGHT = 40;

type Props<T extends string> = {
  options: readonly { value: T; label: string }[];
  /** Null until somebody chooses. */
  value: T | null;
  onChange: (value: T) => void;
  /** What the choice is about, for screen readers. */
  label: string;
  disabled?: boolean;
  testID?: string;
};

/** design.md § 8.13: one of a few, always visible. */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  label,
  disabled = false,
  testID,
}: Props<T>) {
  const { colors, scheme } = useUiTheme();
  return (
    <View
      testID={testID}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
      style={{
        flexDirection: 'row',
        backgroundColor: colors.bg.control,
        borderRadius: radius.md,
        padding: spacing[0.5],
      }}
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <Pressable
            key={option.value}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked: selected, disabled }}
            disabled={disabled}
            hitSlop={{ top: slopFor(HEIGHT), bottom: slopFor(HEIGHT) }}
            onPress={() => {
              if (!selected) onChange(option.value);
            }}
            style={{
              flex: 1,
              minHeight: HEIGHT - 2 * spacing[0.5],
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: radius.sm,
              ...(selected
                ? {
                    backgroundColor: scheme === 'dark' ? colors.bg.controlPressed : colors.bg.raised,
                    ...elevation[scheme].level1,
                  }
                : {}),
            }}
          >
            <Text variant="buttonSmall" tone={disabled ? 'tertiary' : selected ? 'primary' : 'secondary'}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
