import { layout, radius, spacing } from '@solecheck/design/tokens';
import { View } from 'react-native';
import type { LucideIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

const HEIGHT = 24;

export type BadgeTone = 'neutral' | 'inverse' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

type Props = {
  label: string;
  icon?: LucideIcon;
  tone?: BadgeTone;
  testID?: string;
};

/** A status in words, with an icon where the design gives one (design.md § 11.3). */
export function Badge({ label, icon: Icon, tone = 'neutral', testID }: Props) {
  const colors = useColors();
  const palette = {
    neutral: { bg: colors.bg.control, fg: colors.text.primary },
    inverse: { bg: colors.bg.inverse, fg: colors.text.inverse },
    success: { bg: colors.success.solid, fg: colors.success.onSolid },
    warning: { bg: colors.warning.solid, fg: colors.warning.onSolid },
    danger: { bg: colors.danger.solid, fg: colors.danger.onSolid },
    info: { bg: colors.info.solid, fg: colors.info.onSolid },
    accent: { bg: colors.accent.solid, fg: colors.accent.onSolid },
  }[tone];
  return (
    <View
      testID={testID}
      style={{
        minHeight: HEIGHT,
        borderRadius: radius.full,
        backgroundColor: palette.bg,
        paddingHorizontal: spacing[2],
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: spacing[1],
      }}
    >
      {Icon ? <Icon size={layout.iconSize.sm} strokeWidth={layout.iconStroke} color={palette.fg} /> : null}
      <Text variant="badge" color={palette.fg}>
        {label}
      </Text>
    </View>
  );
}
