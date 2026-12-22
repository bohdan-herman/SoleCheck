import { layout, spacing } from '@solecheck/design/tokens';
import { Platform, Pressable } from 'react-native';
import type { LucideIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

type Props = {
  label: string;
  onPress: () => void;
  /** For a screen reader, when the label alone does not say what it acts on. */
  spokenLabel?: string;
  disabled?: boolean;
  /** 16 px after the label, e.g. the chevron of «Řadit». */
  trailingIcon?: LucideIcon;
  /** On a surface that is dark in both themes; always from the tokens. */
  color?: string;
  testID?: string;
};

/** design.md § 8.1 `ghost` / `TextButton`: tertiary actions and links, full touch target. */
export function TextButton({
  label,
  onPress,
  spokenLabel = label,
  disabled = false,
  trailingIcon: Icon,
  color: ownColor,
  testID,
}: Props) {
  const colors = useColors();
  const color = disabled ? colors.text.disabled : (ownColor ?? colors.text.link);
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={spokenLabel}
      accessibilityState={{ disabled }}
      hitSlop={8}
      style={{
        minHeight: layout.minTarget[Platform.OS === 'android' ? 'android' : 'ios'],
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[1],
      }}
    >
      <Text variant="subhead" color={color}>
        {label}
      </Text>
      {Icon ? <Icon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={color} /> : null}
    </Pressable>
  );
}
