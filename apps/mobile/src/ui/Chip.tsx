import { layout, radius, spacing } from '@solecheck/design/tokens';
import { Pressable } from 'react-native';
import { CheckIcon, XIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';
import { slopFor } from './touch';

const SLOP = slopFor(layout.chipHeight);

const shape = {
  minHeight: layout.chipHeight,
  borderRadius: radius.full,
  // 14 on each side (design.md § 8.2).
  paddingHorizontal: spacing[3] + spacing[0.5],
  flexDirection: 'row',
  alignItems: 'center',
  gap: spacing[1],
} as const;

type ActiveFilterChipProps = {
  label: string;
  onRemove: () => void;
  /** Lime, only for «AI stav 8+». */
  accent?: boolean;
  testID?: string;
};

/** A filter in effect; a tap anywhere on it removes it, so the «×» needs no tiny target. */
export function ActiveFilterChip({ label, onRemove, accent = false, testID }: ActiveFilterChipProps) {
  const colors = useColors();
  const fg = accent ? colors.accent.onSolid : colors.selected.fg;
  return (
    <Pressable
      testID={testID}
      onPress={onRemove}
      accessibilityRole="button"
      accessibilityLabel={`Zrušit filtr ${label}`}
      hitSlop={{ top: SLOP, bottom: SLOP }}
      style={{ ...shape, backgroundColor: accent ? colors.accent.solid : colors.selected.bg }}
    >
      <Text variant="buttonSmall" color={fg}>
        {label}
      </Text>
      <XIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={fg} />
    </Pressable>
  );
}

type FilterChipProps = {
  label: string;
  selected: boolean;
  onPress: () => void;
  testID?: string;
};

/** A choice in the filter sheet: outlined, filled with a check when selected. */
export function FilterChip({ label, selected, onPress, testID }: FilterChipProps) {
  const colors = useColors();
  const fg = selected ? colors.selected.fg : colors.text.primary;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      hitSlop={{ top: SLOP, bottom: SLOP }}
      style={{
        ...shape,
        borderWidth: 1,
        borderColor: selected ? colors.selected.bg : colors.border.default,
        backgroundColor: selected ? colors.selected.bg : 'transparent',
      }}
    >
      {selected ? <CheckIcon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={fg} /> : null}
      <Text variant="buttonSmall" color={fg}>
        {label}
      </Text>
    </Pressable>
  );
}
