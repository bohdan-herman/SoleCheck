import { layout, spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useColors } from './theme';

type Props = { children: ReactNode; testID?: string };

/** A tab root: canvas background, top safe area, the screen gutter (design.md § 7.4). */
export function Screen({ children, testID }: Props) {
  const colors = useColors();
  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg.canvas }}>
      <ScrollView
        testID={testID}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          padding: layout.gutter,
          gap: spacing[4],
          maxWidth: layout.maxContentWidth,
          width: '100%',
          alignSelf: 'center',
        }}
      >
        {children}
      </ScrollView>
    </SafeAreaView>
  );
}
