import { ListingSort } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { ScrollView, View } from 'react-native';
import { SORT_LABELS } from '../../labels/catalog';
import { useCatalogStore } from '../../state/catalog';
import { RadioRow } from '../../ui/ChoiceRow';
import { Text } from '../../ui/Text';

/** C3 Řazení: a choice applies at once and closes the sheet. */
export function SortSheet() {
  const router = useRouter();
  const { sort, setSort } = useCatalogStore();
  return (
    <ScrollView
      testID="sort-sheet"
      contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6] }}
    >
      <Text variant="title2" accessibilityRole="header">
        Řazení
      </Text>
      <View accessibilityRole="radiogroup" style={{ paddingTop: spacing[2] }}>
        {ListingSort.options.map((option) => (
          <RadioRow
            key={option}
            testID={`sort-${option}`}
            label={SORT_LABELS[option]}
            selected={option === sort}
            onPress={() => {
              setSort(option);
              router.back();
            }}
          />
        ))}
      </View>
    </ScrollView>
  );
}
