import { layout } from '@solecheck/design/tokens';
import { FlatList } from 'react-native';
import { RadioRow } from '../../ui/ChoiceRow';
import { PickerView } from './PickerView';

type Props = {
  title: string;
  /** Ascending, both ends included. */
  range: { min: number; max: number };
  selected: number | null;
  onSelect: (year: number | null) => void;
  onBack: () => void;
};

/** One end of «Rok vydání»; the newest years first. */
export function YearPicker({ title, range, selected, onSelect, onBack }: Props) {
  const years = Array.from({ length: range.max - range.min + 1 }, (_, index) => range.max - index);
  return (
    <PickerView title={title} onBack={onBack}>
      <FlatList
        data={[null, ...years]}
        keyExtractor={(year) => String(year)}
        contentContainerStyle={{ paddingHorizontal: layout.gutter }}
        renderItem={({ item: year }) => (
          <RadioRow
            testID={`year-${year ?? 'any'}`}
            label={year === null ? 'Libovolný' : String(year)}
            selected={year === selected}
            onPress={() => {
              onSelect(year);
              onBack();
            }}
          />
        )}
      />
    </PickerView>
  );
}
