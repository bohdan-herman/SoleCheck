import { layout, spacing } from '@solecheck/design/tokens';
import { useEffect, type ReactNode } from 'react';
import { BackHandler, View } from 'react-native';
import { IconButton } from '../../ui/IconButton';
import { ChevronLeftIcon } from '../../ui/icons';
import { SearchField } from '../../ui/SearchField';
import { Text } from '../../ui/Text';

type Props = {
  title: string;
  onBack: () => void;
  search?: { value: string; onChange: (text: string) => void; placeholder: string };
  children: ReactNode;
};

/**
 * A second screen inside the filter sheet (design.md C2), not a route: «‹»
 * and the system back button return to the sections, with the draft kept.
 */
export function PickerView({ title, onBack, search, children }: Props) {
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => {
      subscription.remove();
    };
  }, [onBack]);
  return (
    <View style={{ flex: 1 }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          gap: spacing[2],
          paddingHorizontal: spacing[2],
          paddingTop: spacing[4],
        }}
      >
        <IconButton icon={ChevronLeftIcon} label="Zpět" onPress={onBack} testID="picker-back" />
        <Text variant="title2" accessibilityRole="header">
          {title}
        </Text>
      </View>
      {search ? (
        <View style={{ paddingHorizontal: layout.gutter, paddingVertical: spacing[2] }}>
          <SearchField
            testID="picker-search"
            value={search.value}
            onChangeText={search.onChange}
            onClear={() => {
              search.onChange('');
            }}
            placeholder={search.placeholder}
          />
        </View>
      ) : null}
      {children}
    </View>
  );
}
