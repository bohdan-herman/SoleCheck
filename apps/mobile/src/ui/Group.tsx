import { spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from './Text';

/** Rows that belong together, under a small heading (design.md U1, U10). */
export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: spacing[2] }}>
      <Text variant="subhead" tone="secondary" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}
