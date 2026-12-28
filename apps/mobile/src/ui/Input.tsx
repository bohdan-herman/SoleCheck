import { layout, radius, spacing, typography } from '@solecheck/design/tokens';
import { useState, type Ref } from 'react';
import { Pressable, TextInput, View, type TextInputInstance, type TextInputProps } from 'react-native';
import { CircleAlertIcon, EyeIcon, EyeOffIcon } from './icons';
import { Text } from './Text';
import { useUiTheme } from './theme';

type Props = Pick<
  TextInputProps,
  | 'value'
  | 'onChangeText'
  | 'keyboardType'
  | 'autoComplete'
  | 'textContentType'
  | 'autoCapitalize'
  | 'autoCorrect'
  | 'returnKeyType'
  | 'onSubmitEditing'
  | 'editable'
  | 'placeholder'
  | 'maxLength'
  | 'multiline'
> & {
  label: string;
  error?: string | null | undefined;
  helper?: string | undefined;
  /** A password: hidden, with «Zobrazit heslo». */
  secure?: boolean;
  /** Text before the value, e.g. «+420». */
  prefix?: string | undefined;
  /** Text after the value, e.g. «Kč». */
  suffix?: string;
  onBlur?: () => void;
  inputRef?: Ref<TextInputInstance>;
  testID?: string;
};

/** About four lines of a `TextArea`; it grows with the text. */
const MULTILINE_HEIGHT = 112;

/**
 * design.md § 8.4 `Input`: label above, 52 high, `bg.raised`, 1 px
 * `border.strong` (2 px `border.focus` when focused); an error turns the
 * outline `danger.solid` and shows icon + text below (announced).
 */
export function Input({
  label,
  error,
  helper,
  secure = false,
  multiline = false,
  prefix,
  suffix,
  onBlur,
  inputRef,
  testID,
  ...props
}: Props) {
  const { colors, fontsLoaded } = useUiTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const borderColor = error ? colors.danger.solid : focused ? colors.border.focus : colors.border.strong;
  return (
    <View style={{ gap: spacing[1] }}>
      <Text variant="subhead">{label}</Text>
      <View
        style={{
          minHeight: layout.inputHeight,
          borderRadius: radius.md,
          backgroundColor: colors.bg.raised,
          borderWidth: focused || error ? 2 : 1,
          borderColor,
          flexDirection: 'row',
          alignItems: 'center',
          paddingHorizontal: spacing[3],
          gap: spacing[2],
        }}
      >
        {prefix ? <Text tone="secondary">{prefix}</Text> : null}
        <TextInput
          {...props}
          multiline={multiline}
          ref={inputRef}
          testID={testID}
          accessibilityLabel={label}
          accessibilityHint={error ?? helper}
          secureTextEntry={secure && !revealed}
          placeholderTextColor={colors.text.tertiary}
          onFocus={() => {
            setFocused(true);
          }}
          onBlur={() => {
            setFocused(false);
            onBlur?.();
          }}
          style={{
            flex: 1,
            color: colors.text.primary,
            fontSize: typography.body.fontSize,
            paddingVertical: spacing[3],
            ...(multiline ? { minHeight: MULTILINE_HEIGHT, textAlignVertical: 'top' } : {}),
            ...(fontsLoaded ? { fontFamily: typography.body.fontFamily } : {}),
          }}
        />
        {suffix ? <Text tone="secondary">{suffix}</Text> : null}
        {secure ? (
          <Pressable
            onPress={() => {
              setRevealed((shown) => !shown);
            }}
            accessibilityRole="button"
            accessibilityLabel={revealed ? 'Skrýt heslo' : 'Zobrazit heslo'}
            hitSlop={12}
          >
            {revealed ? (
              <EyeOffIcon
                size={layout.iconSize.md}
                strokeWidth={layout.iconStroke}
                color={colors.text.secondary}
              />
            ) : (
              <EyeIcon
                size={layout.iconSize.md}
                strokeWidth={layout.iconStroke}
                color={colors.text.secondary}
              />
            )}
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <View
          accessibilityRole="alert"
          accessibilityLiveRegion="polite"
          style={{ flexDirection: 'row', gap: spacing[1], alignItems: 'center' }}
        >
          <CircleAlertIcon
            size={layout.iconSize.sm}
            strokeWidth={layout.iconStroke}
            color={colors.danger.text}
          />
          <Text variant="footnote" tone="danger">
            {error}
          </Text>
        </View>
      ) : helper ? (
        <Text variant="footnote" tone="tertiary">
          {helper}
        </Text>
      ) : null}
    </View>
  );
}
