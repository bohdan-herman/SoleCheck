import type { PrimaryColor } from '@solecheck/contracts';
import { layout, multiSwatch, opacity, radius, spacing, swatches } from '@solecheck/design/tokens';
import { Pressable, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colorLabel } from '../labels/catalog';
import { CheckIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

const SIZE = 44;
const RING_GAP = spacing[0.5];
const CHECK_DISC = 24;
/** Quarter circles clockwise from the top, in a 2×2 box. */
const SECTORS = [
  { d: 'M1 1V0A1 1 0 0 1 2 1Z', fill: multiSwatch[0] },
  { d: 'M1 1H2A1 1 0 0 1 1 2Z', fill: multiSwatch[1] },
  { d: 'M1 1V2A1 1 0 0 1 0 1Z', fill: multiSwatch[2] },
  { d: 'M1 1H0A1 1 0 0 1 1 0Z', fill: multiSwatch[3] },
];

type Props = {
  color: PrimaryColor;
  selected: boolean;
  /** No offered pair has it: dimmed, still selectable. */
  dimmed: boolean;
  onPress: () => void;
};

/** design.md § 8.13: the shoe's colour with its name; «vícebarevná» is four sectors. */
export function ColorSwatch({ color, selected, dimmed, onPress }: Props) {
  const colors = useColors();
  const label = colorLabel(color);
  const multi = color === 'multi';
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{ alignItems: 'center', gap: spacing[1], opacity: dimmed && !selected ? opacity.disabled : 1 }}
    >
      <View
        style={{
          padding: RING_GAP,
          borderRadius: radius.full,
          borderWidth: 2,
          borderColor: selected ? colors.border.focus : 'transparent',
        }}
      >
        <View
          style={{
            width: SIZE,
            height: SIZE,
            borderRadius: radius.full,
            borderWidth: 1,
            borderColor: colors.border.strong,
            overflow: 'hidden',
            alignItems: 'center',
            justifyContent: 'center',
            ...(multi ? {} : { backgroundColor: swatches[color].fill }),
          }}
        >
          {multi ? (
            <Svg width={SIZE} height={SIZE} viewBox="0 0 2 2" style={{ position: 'absolute' }}>
              {SECTORS.map((sector) => (
                <Path key={sector.d} {...sector} />
              ))}
            </Svg>
          ) : null}
          {selected ? (
            <View
              style={{
                width: CHECK_DISC,
                height: CHECK_DISC,
                borderRadius: radius.full,
                alignItems: 'center',
                justifyContent: 'center',
                ...(multi ? { backgroundColor: colors.bg.raised } : {}),
              }}
            >
              <CheckIcon
                size={layout.iconSize.sm}
                strokeWidth={layout.iconStroke}
                color={multi ? colors.text.primary : swatches[color].check}
              />
            </View>
          ) : null}
        </View>
      </View>
      <Text variant="caption" align="center">
        {label}
      </Text>
    </Pressable>
  );
}
