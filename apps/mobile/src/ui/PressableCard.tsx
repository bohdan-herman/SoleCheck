import { radius, spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { Pressable } from 'react-native';
import { useColors } from './theme';

type Props = {
  /** All of the row in words: a screen reader meets it as one button. */
  label: string;
  onPress: () => void;
  children: ReactNode;
  testID?: string;
};

/** A row of an administrator's list that opens its detail. */
export function PressableCard({ label, onPress, children, testID }: Props) {
  const colors = useColors();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: pressed ? colors.bg.controlPressed : colors.bg.raised,
      })}
    >
      {children}
    </Pressable>
  );
}
