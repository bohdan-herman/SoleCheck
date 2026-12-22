import { layout } from '@solecheck/design/tokens';
import { Platform, Pressable } from 'react-native';
import { Text } from './Text';
import { useColors } from './theme';

type Props = { label: string; onPress: () => void; disabled?: boolean; testID?: string };

/** design.md § 8.1 `ghost` / `TextButton`: tertiary actions and links, full touch target. */
export function TextButton({ label, onPress, disabled = false, testID }: Props) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      hitSlop={8}
      style={{
        minHeight: layout.minTarget[Platform.OS === 'android' ? 'android' : 'ios'],
        justifyContent: 'center',
      }}
    >
      <Text variant="subhead" color={disabled ? colors.text.disabled : colors.text.link}>
        {label}
      </Text>
    </Pressable>
  );
}
