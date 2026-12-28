import { radius, spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from './Text';
import { useColors } from './theme';

type Props = { title: string; children: ReactNode; testID?: string };

/** A block of a detail with its heading. */
export function Section({ title, children, testID }: Props) {
  const colors = useColors();
  return (
    <View testID={testID} style={{ gap: spacing[2] }}>
      <Text variant="title3" accessibilityRole="header">
        {title}
      </Text>
      <View
        style={{
          gap: spacing[3],
          padding: spacing[4],
          borderRadius: radius.lg,
          backgroundColor: colors.bg.raised,
        }}
      >
        {children}
      </View>
    </View>
  );
}
