import { layout, spacing } from '@solecheck/design/tokens';
import { ScrollView } from 'react-native';
import { ActiveFilterChip } from '../../ui/Chip';
import { TextButton } from '../../ui/TextButton';
import { EMPTY_FILTER, filterChips, type CatalogFilter } from './filter';

type Props = { filter: CatalogFilter; onChange: (filter: CatalogFilter) => void };

/** The filters in effect, one chip per value; «Zrušit vše» from two of them (design.md C1). */
export function FilterChips({ filter, onChange }: Props) {
  const chips = filterChips(filter);
  if (chips.length === 0) return null;
  return (
    <ScrollView
      testID="filter-chips"
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: spacing[2], paddingHorizontal: layout.gutter, alignItems: 'center' }}
    >
      {chips.map((chip) => (
        <ActiveFilterChip
          key={chip.key}
          testID={`chip-${chip.key}`}
          label={chip.label}
          accent={chip.kind === 'ai'}
          onRemove={() => {
            onChange(chip.without);
          }}
        />
      ))}
      {chips.length >= 2 ? (
        <TextButton
          testID="chips-clear"
          label="Zrušit vše"
          onPress={() => {
            onChange(EMPTY_FILTER);
          }}
        />
      ) : null}
    </ScrollView>
  );
}
