import { elevation, layout, radius, spacing } from '@solecheck/design/tokens';
import { View } from 'react-native';
import { conditionLevel } from '../../labels/condition';
import { ShieldCheckIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useUiTheme } from '../../ui/theme';

const HEIGHT = 24;
const ICON = 14;
const DOT = 7;

/** «9/10» on a card's photo (design.md § 8.6); the dot only repeats what the number says. */
export function AiScoreBadge({ score }: { score: number }) {
  const { colors, scheme } = useUiTheme();
  return (
    <View
      testID="ai-score"
      style={{
        minHeight: HEIGHT,
        borderRadius: radius.full,
        backgroundColor: colors.bg.raised,
        paddingHorizontal: spacing[2],
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[1],
        ...elevation[scheme].level1,
      }}
    >
      <ShieldCheckIcon size={ICON} strokeWidth={layout.iconStroke} color={colors.text.primary} />
      <Text variant="badge">{`${score}/10`}</Text>
      <View
        style={{
          width: DOT,
          height: DOT,
          borderRadius: radius.full,
          borderWidth: 1,
          borderColor: colors.border.strong,
          backgroundColor: colors.ai[conditionLevel(score).color],
        }}
      />
    </View>
  );
}
