import { layout, opacity, radius, spacing, type ThemeColors } from '@solecheck/design/tokens';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text } from './Text';
import { useColors } from './theme';

export type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'danger';
export type ButtonSize = 'lg' | 'md';

type Props = {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  disabled?: boolean;
  loading?: boolean;
  testID?: string;
};

function variantColors(colors: ThemeColors, variant: ButtonVariant, pressed: boolean) {
  switch (variant) {
    case 'primary':
      return {
        bg: pressed ? colors.action.primaryPressed : colors.action.primary,
        fg: colors.action.onPrimary,
        border: undefined,
      };
    case 'accent':
      return {
        bg: pressed ? colors.accent.solidPressed : colors.accent.solid,
        fg: colors.accent.onSolid,
        border: undefined,
      };
    case 'danger':
      return { bg: colors.action.danger, fg: colors.action.onDanger, border: undefined };
    case 'secondary':
      return {
        bg: pressed ? colors.bg.controlPressed : 'transparent',
        fg: colors.text.primary,
        border: colors.text.primary,
      };
  }
}

/** design.md § 8.1: lg 52 / md 44, spinner instead of the label while loading. */
export function Button({
  label,
  onPress,
  variant = 'primary',
  size = 'lg',
  disabled = false,
  loading = false,
  testID,
}: Props) {
  const colors = useColors();
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={loading ? `${label}, načítání` : label}
      accessibilityState={{ disabled: inactive, busy: loading }}
      style={({ pressed }) => {
        const c = variantColors(colors, variant, pressed);
        return {
          minHeight: layout.buttonHeight[size],
          borderRadius: size === 'lg' ? radius.lg : radius.md,
          backgroundColor: c.bg,
          paddingHorizontal: spacing[5],
          alignItems: 'center',
          justifyContent: 'center',
          opacity: disabled ? opacity.disabled : 1,
          ...(c.border ? { borderWidth: 1.5, borderColor: c.border } : {}),
        };
      }}
    >
      {({ pressed }) => {
        const c = variantColors(colors, variant, pressed);
        return loading ? (
          <ActivityIndicator color={c.fg} />
        ) : (
          <View>
            <Text variant="button" color={c.fg}>
              {label}
            </Text>
          </View>
        );
      }}
    </Pressable>
  );
}
