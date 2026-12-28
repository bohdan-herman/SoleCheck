import { layout, spacing } from '@solecheck/design/tokens';
import { ScrollView, View } from 'react-native';
import { FilterChip } from './Chip';

type Props<T extends string> = {
  /** Null stands for «all» or «none of these». */
  options: readonly { value: T | null; label: string }[];
  value: T | null;
  onChange: (value: T | null) => void;
  /** `{name}-{value}` are the test ids. */
  name: string;
};

/** One of several chips in a row that scrolls to the side. */
export function ChipRow<T extends string>({ options, value, onChange, name }: Props<T>) {
  return (
    <View>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{
          gap: spacing[2],
          paddingHorizontal: layout.gutter,
          paddingTop: spacing[3],
        }}
      >
        {options.map((option) => (
          <FilterChip
            key={option.label}
            testID={`${name}-${option.value ?? 'all'}`}
            label={option.label}
            selected={option.value === value}
            onPress={() => {
              onChange(option.value);
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}
