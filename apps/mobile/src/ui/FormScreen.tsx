import { layout, spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { XIcon } from './icons';
import { useColors } from './theme';

type Props = {
  children: ReactNode;
  /** Shows «×» in the header (modal screens of the auth stack, design.md A1). */
  onClose?: () => void;
  testID?: string;
};

/** A modal form: header with «×», scrolling content that stays above the keyboard. */
export function FormScreen({ children, onClose, testID }: Props) {
  const colors = useColors();
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.bg.canvas }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {onClose ? (
          <View
            style={{ paddingHorizontal: layout.gutter, paddingTop: spacing[2], alignItems: 'flex-start' }}
          >
            <Pressable
              onPress={onClose}
              accessibilityRole="button"
              accessibilityLabel="Zavřít"
              hitSlop={12}
              style={{
                minWidth: layout.minTarget.ios,
                minHeight: layout.minTarget.ios,
                justifyContent: 'center',
              }}
            >
              <XIcon size={layout.iconSize.lg} strokeWidth={layout.iconStroke} color={colors.text.primary} />
            </Pressable>
          </View>
        ) : null}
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
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
