import { radius } from '@solecheck/design/tokens';
import { formatSizeNumber, spokenSize, type SizeSystem } from '@solecheck/domain';
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { useColors } from './theme';

const MIN_WIDTH = 48;
const HEIGHT = 44;

type Props = {
  system: SizeSystem;
  size: number;
  selected: boolean;
  /** Chosen earlier, but nobody sells it now: struck through, still removable. */
  unavailable?: boolean;
  onPress: () => void;
};

/** design.md § 8.3: the number alone, its system is named above the grid. */
export function SizeChip({ system, size, selected, unavailable = false, onPress }: Props) {
  const colors = useColors();
  const color = selected ? colors.selected.fg : unavailable ? colors.text.disabled : colors.text.primary;
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={`${spokenSize(system, size)}${unavailable ? ', nedostupné' : ''}`}
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={{
        minWidth: MIN_WIDTH,
        minHeight: HEIGHT,
        borderRadius: radius.sm,
        borderWidth: 1,
        borderColor: selected ? colors.selected.bg : colors.border.strong,
        backgroundColor: selected ? colors.selected.bg : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text variant="buttonSmall" color={color}>
        {formatSizeNumber(size)}
      </Text>
      {unavailable ? (
        <View
          style={{ position: 'absolute', left: '20%', right: '20%', height: 1.5, backgroundColor: color }}
        />
      ) : null}
    </Pressable>
  );
}
