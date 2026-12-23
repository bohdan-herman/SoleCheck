import { elevation, layout, opacity, radius } from '@solecheck/design/tokens';
import { Pressable, View } from 'react-native';
import type { LucideIcon } from './icons';
import { useUiTheme } from './theme';
import { slopFor } from './touch';

const SIZE = 44;

type Props = {
  icon: LucideIcon;
  /** Always spoken: an icon alone says nothing to a screen reader. */
  label: string;
  onPress: () => void;
  onLongPress?: () => void;
  /** `floating`: on a photo, a raised circle with a shadow; `inverse`: the filter button. */
  variant?: 'plain' | 'inverse' | 'floating';
  size?: number;
  color?: string;
  disabled?: boolean;
  testID?: string;
};

/** design.md § 8.13 `IconButton`: 36–44 visually, a full touch target around it. */
export function IconButton({
  icon: Icon,
  label,
  onPress,
  onLongPress,
  variant = 'plain',
  size = SIZE,
  color,
  disabled = false,
  testID,
}: Props) {
  const { colors, scheme } = useUiTheme();
  const surface =
    variant === 'inverse' ? colors.bg.inverse : variant === 'floating' ? colors.bg.raised : 'transparent';
  const iconColor = color ?? (variant === 'inverse' ? colors.text.inverse : colors.text.primary);
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      onLongPress={onLongPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={slopFor(size)}
      style={({ pressed }) => ({
        width: size,
        height: size,
        borderRadius: variant === 'inverse' ? radius.md : radius.full,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed && variant === 'plain' ? colors.bg.controlPressed : surface,
        opacity: disabled ? opacity.disabled : 1,
        ...(variant === 'floating' ? elevation[scheme].level1 : {}),
      })}
    >
      <View pointerEvents="none">
        <Icon size={layout.iconSize.md} strokeWidth={layout.iconStroke} color={iconColor} />
      </View>
    </Pressable>
  );
}
