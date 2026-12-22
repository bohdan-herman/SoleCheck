import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import type { ReactNode, Ref } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View, type ScrollViewInstance } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { IconButton } from '../../ui/IconButton';
import { ChevronLeftIcon, XIcon } from '../../ui/icons';
import { OfflineBanner } from '../../ui/OfflineBanner';
import { Stepper } from '../../ui/Stepper';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';

const STEP_NAMES = ['Model', 'Detaily', 'Fotky', 'Souhrn'] as const;

type Props = {
  step: 1 | 2 | 3 | 4;
  /** «‹» to the previous step; without it only «×». */
  onBack?: () => void;
  /** Runs before the wizard closes; the draft stays on the server. */
  onClose?: () => void;
  footer?: ReactNode;
  /** The screen brings its own list instead of a scroll view. */
  scroll?: boolean;
  scrollRef?: Ref<ScrollViewInstance>;
  testID: string;
  children: ReactNode;
};

/** The frame of P1–P4: header, stepper, content and the sticky button (design.md § 6.3). */
export function WizardScreen({
  step,
  onBack,
  onClose,
  footer,
  scroll = true,
  scrollRef,
  testID,
  children,
}: Props) {
  const colors = useColors();
  const router = useRouter();
  return (
    <SafeAreaView
      testID={testID}
      edges={footer ? ['top'] : ['top', 'bottom']}
      style={{ flex: 1, backgroundColor: colors.bg.canvas }}
    >
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={{ paddingHorizontal: layout.gutter, paddingBottom: spacing[3], gap: spacing[2] }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}>
            {onBack ? (
              <IconButton testID="wizard-back" icon={ChevronLeftIcon} label="Zpět" onPress={onBack} />
            ) : null}
            <View style={{ flex: 1 }}>
              <Text variant="subhead" accessibilityRole="header">
                {`Nový inzerát · krok ${step} ze ${STEP_NAMES.length}`}
              </Text>
            </View>
            <IconButton
              testID="wizard-close"
              icon={XIcon}
              label="Zavřít, koncept zůstane uložený"
              onPress={() => {
                onClose?.();
                router.dismissTo('/sell');
              }}
            />
          </View>
          <Stepper step={step} steps={STEP_NAMES} />
        </View>
        <OfflineBanner />
        {scroll ? (
          <ScrollView
            ref={scrollRef}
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
        ) : (
          <View style={{ flex: 1 }}>{children}</View>
        )}
        {footer}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
