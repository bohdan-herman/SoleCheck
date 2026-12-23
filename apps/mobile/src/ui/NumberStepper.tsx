import { spacing } from '@solecheck/design/tokens';
import { View } from 'react-native';
import { IconButton } from './IconButton';
import { MinusIcon, PlusIcon } from './icons';
import { Text } from './Text';

const VALUE_WIDTH = 72;

type Props = {
  label: string;
  value: number | null;
  min: number;
  max: number;
  /** Where the first press starts when there is no value yet. */
  start: number;
  /** What a long press adds. */
  leap?: number;
  suffix?: string;
  onChange: (value: number) => void;
  testID: string;
};

/** design.md § 8.8: «−» value «+»; one adjustable element for a screen reader. */
export function NumberStepper({
  label,
  value,
  min,
  max,
  start,
  leap = 1,
  suffix = '',
  onChange,
  testID,
}: Props) {
  const move = (by: number) => {
    onChange(value === null ? start : Math.min(max, Math.max(min, Math.floor(value) + by)));
  };
  const text = value === null ? '–' : `${String(value).replace('.', ',')}${suffix}`;
  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ text: value === null ? 'nezadáno' : text }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={({ nativeEvent }) => {
        move(nativeEvent.actionName === 'increment' ? 1 : -1);
      }}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}
    >
      <View style={{ flex: 1 }}>
        <Text>{label}</Text>
      </View>
      <IconButton
        testID={`${testID}-minus`}
        icon={MinusIcon}
        label="Ubrat"
        disabled={value !== null && value <= min}
        onPress={() => {
          move(-1);
        }}
        onLongPress={() => {
          move(-leap);
        }}
      />
      <View style={{ width: VALUE_WIDTH }}>
        <Text variant="bodyStrong" align="center">
          {text}
        </Text>
      </View>
      <IconButton
        testID={`${testID}-plus`}
        icon={PlusIcon}
        label="Přidat"
        disabled={value !== null && value >= max}
        onPress={() => {
          move(1);
        }}
        onLongPress={() => {
          move(leap);
        }}
      />
    </View>
  );
}
