import { layout, radius, spacing, typography } from '@solecheck/design/tokens';
import { Pressable, TextInput, View } from 'react-native';
import { SearchIcon, XIcon } from './icons';
import { useUiTheme } from './theme';
import { slopFor } from './touch';

/** api.yaml `q`. */
const MAX_LENGTH = 80;

type Props = {
  value: string;
  onChangeText: (text: string) => void;
  onClear: () => void;
  onSubmit?: () => void;
  placeholder: string;
  autoFocus?: boolean;
  testID?: string;
};

/** design.md § 8.4 `SearchField`: 44 high, `bg.subtle`, no outline, «×» clears it. */
export function SearchField({
  value,
  onChangeText,
  onClear,
  onSubmit,
  placeholder,
  autoFocus = false,
  testID,
}: Props) {
  const { colors, fontsLoaded } = useUiTheme();
  return (
    <View
      style={{
        minHeight: layout.searchHeight,
        borderRadius: radius.md,
        backgroundColor: colors.bg.subtle,
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[2],
        paddingHorizontal: spacing[3],
      }}
    >
      <SearchIcon size={layout.iconSize.md} strokeWidth={layout.iconStroke} color={colors.text.secondary} />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        placeholder={placeholder}
        autoFocus={autoFocus}
        placeholderTextColor={colors.text.tertiary}
        accessibilityLabel={placeholder}
        accessibilityRole="search"
        returnKeyType="search"
        autoCorrect={false}
        autoCapitalize="none"
        maxLength={MAX_LENGTH}
        style={{
          flex: 1,
          color: colors.text.primary,
          fontSize: typography.body.fontSize,
          paddingVertical: spacing[2],
          ...(fontsLoaded ? { fontFamily: typography.body.fontFamily } : {}),
        }}
      />
      {value === '' ? null : (
        <Pressable
          onPress={onClear}
          accessibilityRole="button"
          accessibilityLabel="Vymazat hledání"
          hitSlop={slopFor(layout.iconSize.md)}
          {...(testID === undefined ? {} : { testID: `${testID}-clear` })}
        >
          <XIcon size={layout.iconSize.md} strokeWidth={layout.iconStroke} color={colors.text.secondary} />
        </Pressable>
      )}
    </View>
  );
}
