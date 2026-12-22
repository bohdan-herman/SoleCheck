import type { Facets } from '@solecheck/contracts';
import { layout } from '@solecheck/design/tokens';
import { formatCount } from '@solecheck/domain';
import { useState } from 'react';
import { FlatList } from 'react-native';
import { CheckboxRow } from '../../ui/ChoiceRow';
import { EmptyState } from '../../ui/EmptyState';
import { SearchXIcon } from '../../ui/icons';
import { PickerView } from './PickerView';

type Props = {
  brands: Facets['brands'];
  selected: readonly string[];
  onToggle: (brand: string) => void;
  onBack: () => void;
};

/** Every brand on offer, with the number of its listings. */
export function BrandPicker({ brands, selected, onToggle, onBack }: Props) {
  const [search, setSearch] = useState('');
  const wanted = search.trim().toLowerCase();
  return (
    <PickerView
      title="Značka"
      onBack={onBack}
      search={{ value: search, onChange: setSearch, placeholder: 'Hledat značku' }}
    >
      <FlatList
        data={brands.filter(({ brand }) => brand.toLowerCase().includes(wanted))}
        keyExtractor={({ brand }) => brand}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: layout.gutter }}
        ListEmptyComponent={<EmptyState icon={SearchXIcon} title="Nic jsme nenašli" />}
        renderItem={({ item }) => (
          <CheckboxRow
            testID={`brand-${item.brand}`}
            label={item.brand}
            meta={formatCount(item.count)}
            selected={selected.includes(item.brand)}
            onPress={() => {
              onToggle(item.brand);
            }}
          />
        )}
      />
    </PickerView>
  );
}
