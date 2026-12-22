import { ListingSort } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { Pressable, ScrollView, View } from 'react-native';
import { SORT_LABELS } from '../../labels/catalog';
import { useCatalogStore } from '../../state/catalog';
import { CheckIcon } from '../../ui/icons';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';

/** C3 Řazení: a choice applies at once and closes the sheet. */
export function SortSheet() {
  const router = useRouter();
  const colors = useColors();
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
        {ListingSort.options.map((option) => {
          const selected = option === sort;
          return (
            <Pressable
              key={option}
              testID={`sort-${option}`}
              accessibilityRole="radio"
              accessibilityLabel={SORT_LABELS[option]}
              accessibilityState={{ checked: selected }}
              onPress={() => {
                setSort(option);
                router.back();
              }}
              style={{
                minHeight: layout.buttonHeight.lg,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: spacing[2],
              }}
            >
              <Text variant={selected ? 'bodyStrong' : 'body'}>{SORT_LABELS[option]}</Text>
              {selected ? (
                <CheckIcon
                  size={layout.iconSize.md}
                  strokeWidth={layout.iconStroke}
                  color={colors.text.primary}
                />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </ScrollView>
  );
}
