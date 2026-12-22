import { radius, spacing, typography } from '@solecheck/design/tokens';
import { useRef } from 'react';
import { Pressable, TextInput, View, type TextInputInstance } from 'react-native';
import { Text } from './Text';
import { useUiTheme } from './theme';

export const CODE_LENGTH = 6;

type Props = {
  value: string;
  onChange: (code: string) => void;
  /** Called once all six digits are in (typed, pasted or autofilled from the SMS / mail bar). */
  onComplete: (code: string) => void;
  invalid?: boolean;
  disabled?: boolean;
  testID?: string;
};

/**
 * design.md § 8.4 `CodeInput`: six 48×56 cells over one hidden field, so
 * pasting and the system's one-time-code autofill (`oneTimeCode`) fill all
 * cells at once; only digits are kept.
 */
export function CodeInput({ value, onChange, onComplete, invalid = false, disabled = false, testID }: Props) {
  const { colors, fontsLoaded } = useUiTheme();
  const input = useRef<TextInputInstance>(null);
  const cells = Array.from({ length: CODE_LENGTH }, (_, i) => value[i] ?? '');
  return (
    <Pressable
      onPress={() => input.current?.focus()}
      accessible={false}
      style={{ flexDirection: 'row', gap: spacing[2], justifyContent: 'center' }}
    >
      {cells.map((digit, i) => (
        <View
          // The cells are positions, not items: the index is their identity.

          key={i}
          importantForAccessibility="no-hide-descendants"
          style={{
            width: 48,
            height: 56,
            borderRadius: radius.md,
            backgroundColor: colors.bg.raised,
            borderWidth: invalid || i === value.length ? 2 : 1,
            borderColor: invalid
              ? colors.danger.solid
              : i === value.length
                ? colors.border.focus
                : colors.border.strong,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text variant="title2">{digit}</Text>
        </View>
      ))}
      <TextInput
        ref={input}
        testID={testID}
        value={value}
        editable={!disabled}
        autoFocus
        onChangeText={(text) => {
          const digits = text.replace(/\D/g, '').slice(0, CODE_LENGTH);
          onChange(digits);
          if (digits.length === CODE_LENGTH) onComplete(digits);
        }}
        keyboardType="number-pad"
        textContentType="oneTimeCode"
        autoComplete="one-time-code"
        maxLength={CODE_LENGTH}
        accessibilityLabel="Šestimístný kód"
        accessibilityValue={{ text: value.split('').join(' ') }}
        caretHidden
        style={{
          position: 'absolute',
          width: '100%',
          height: '100%',
          opacity: 0,
          ...(fontsLoaded ? { fontFamily: typography.body.fontFamily } : {}),
        }}
      />
    </Pressable>
  );
}
