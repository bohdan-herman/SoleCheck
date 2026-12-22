import { layout, spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ChevronLeftIcon, XIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

export type HeaderAction = { label: string; onPress: () => void; disabled?: boolean; testID?: string };

type Props = {
  children: ReactNode;
  /** Shows «×» in the header (modal screens of the auth stack, design.md A1). */
  onClose?: () => void;
  /** Shows «‹» in the header (pushed screens such as U9). */
  onBack?: () => void;
  /** A text action on the right of the header, e.g. «Uložit» (design.md U9). */
  action?: HeaderAction | null;
  testID?: string;
};

const TARGET = {
  minWidth: layout.minTarget.ios,
  minHeight: layout.minTarget.ios,
  justifyContent: 'center',
} as const;

/** A form screen: header («×» or «‹», optional action), content that stays above the keyboard. */
export function FormScreen({ children, onClose, onBack, action, testID }: Props) {
  const colors = useColors();
  const leading = onClose ?? onBack;
  const iconProps = { size: layout.iconSize.lg, strokeWidth: layout.iconStroke, color: colors.text.primary };
  return (
    <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: colors.bg.canvas }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {leading || action ? (
          <View
            style={{
              paddingHorizontal: layout.gutter,
              paddingTop: spacing[2],
              flexDirection: 'row',
              justifyContent: 'space-between',
              alignItems: 'center',
            }}
          >
            {leading ? (
              <Pressable
                onPress={leading}
                accessibilityRole="button"
                accessibilityLabel={onClose ? 'Zavřít' : 'Zpět'}
                hitSlop={12}
                style={TARGET}
              >
                {onClose ? <XIcon {...iconProps} /> : <ChevronLeftIcon {...iconProps} />}
              </Pressable>
            ) : (
              <View />
            )}
            {action ? (
              <Pressable
                testID={action.testID}
                onPress={action.onPress}
                disabled={action.disabled}
                accessibilityRole="button"
                accessibilityLabel={action.label}
                accessibilityState={{ disabled: action.disabled === true }}
                hitSlop={12}
                style={TARGET}
              >
                <Text variant="bodyStrong" color={action.disabled ? colors.text.disabled : colors.text.link}>
                  {action.label}
                </Text>
              </Pressable>
            ) : null}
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
