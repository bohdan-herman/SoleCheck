import { layout, spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton } from '../../ui/IconButton';
import { ChevronLeftIcon } from '../../ui/icons';
import { OfflineBanner } from '../../ui/OfflineBanner';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';

const STEPS = 2;

type Props = {
  title: string;
  step: 1 | 2;
  onBack: () => void;
  footer?: ReactNode;
  testID: string;
  children: ReactNode;
};

/** The frame of K2 and K4: «‹», the title, «krok 1 ze 2», the content and the sticky bar. */
export function CheckoutFrame({ title, step, onBack, footer, testID, children }: Props) {
  const colors = useColors();
  return (
    <SafeAreaView
      testID={testID}
      edges={footer ? ['top'] : ['top', 'bottom']}
      style={{ flex: 1, backgroundColor: colors.bg.canvas }}
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <OfflineBanner />
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            gap: spacing[2],
            paddingHorizontal: layout.gutter,
          }}
        >
          <IconButton testID="checkout-back" icon={ChevronLeftIcon} label="Zpět" onPress={onBack} />
          <View style={{ flex: 1 }}>
            <Text variant="title2" accessibilityRole="header">
              {title}
            </Text>
          </View>
          <Text variant="footnote" tone="secondary">
            {`krok ${step} ze ${STEPS}`}
          </Text>
        </View>
        <ScrollView
          style={{ flex: 1 }}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{
            padding: layout.gutter,
            gap: spacing[6],
            maxWidth: layout.maxContentWidth,
            width: '100%',
            alignSelf: 'center',
          }}
        >
          {children}
        </ScrollView>
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
