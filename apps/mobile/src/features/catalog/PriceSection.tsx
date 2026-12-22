import { spacing } from '@solecheck/design/tokens';
import { formatCount } from '@solecheck/domain';
import { View } from 'react-native';
import { Input } from '../../ui/Input';
import { RangeSlider } from '../../ui/Slider';
import { normalisePrice, type CatalogFilter, type PriceBounds } from './filter';

const STEP = 100;
const ACCESSIBILITY_STEP = 500;
/** 500 000 Kč, the highest price of a listing, has six digits. */
const MAX_DIGITS = 6;

/** The offered prices rounded outwards to whole hundreds. */
export function priceBounds({ min, max }: { min: number; max: number }): PriceBounds {
  return { min: Math.floor(min / STEP) * STEP, max: Math.ceil(max / STEP) * STEP };
}

type FieldProps = {
  label: string;
  value: number | null;
  placeholder: number;
  onChange: (value: number | null) => void;
  onBlur: () => void;
  testID: string;
};

function PriceField({ label, value, placeholder, onChange, onBlur, testID }: FieldProps) {
  return (
    <View style={{ flex: 1 }}>
      <Input
        testID={testID}
        label={label}
        value={value === null ? '' : String(value)}
        placeholder={formatCount(placeholder)}
        suffix="Kč"
        keyboardType="number-pad"
        maxLength={MAX_DIGITS}
        onChangeText={(text) => {
          const digits = text.replace(/\D/g, '');
          onChange(digits === '' ? null : Number(digits));
        }}
        onBlur={onBlur}
      />
    </View>
  );
}

type Props = { filter: CatalogFilter; bounds: PriceBounds; onChange: (filter: CatalogFilter) => void };

/** C2.4: the slider and the two fields move the same two numbers. */
export function PriceSection({ filter, bounds, onChange }: Props) {
  const { priceMin, priceMax } = filter;
  const scale = { ...bounds, step: STEP };
  const clamp = (value: number) => Math.min(Math.max(value, bounds.min), bounds.max);
  const low = clamp(priceMin ?? bounds.min);
  const high = Math.max(clamp(priceMax ?? bounds.max), low);
  const settle = () => {
    onChange(normalisePrice(filter, bounds));
  };
  return (
    <View style={{ gap: spacing[4] }}>
      {bounds.min === bounds.max ? null : (
        <RangeSlider
          testKey="price"
          low={low}
          high={high}
          scale={scale}
          accessibilityStep={ACCESSIBILITY_STEP}
          labels={{ low: 'Cena od', high: 'Cena do' }}
          spoken={(value) => `${formatCount(value)} korun`}
          onChange={(min, max) => {
            onChange(normalisePrice({ ...filter, priceMin: min, priceMax: max }, bounds));
          }}
        />
      )}
      <View style={{ flexDirection: 'row', gap: spacing[3] }}>
        <PriceField
          testID="price-from"
          label="Od"
          value={priceMin}
          placeholder={bounds.min}
          onChange={(value) => {
            onChange({ ...filter, priceMin: value });
          }}
          onBlur={settle}
        />
        <PriceField
          testID="price-to"
          label="Do"
          value={priceMax}
          placeholder={bounds.max}
          onChange={(value) => {
            onChange({ ...filter, priceMax: value });
          }}
          onBlur={settle}
        />
      </View>
    </View>
  );
}
