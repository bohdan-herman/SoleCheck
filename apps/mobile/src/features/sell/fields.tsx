import { formatCzk, LISTING_DESCRIPTION_MAX } from '@solecheck/domain';
import { useQuery } from '@tanstack/react-query';
import { fetchConfig } from '../../api/catalog';
import { Input } from '../../ui/Input';
import { Text } from '../../ui/Text';
import { groupedPrice, priceDigits, priceOf } from './draft';

/** «Kupující zaplatí 2 500 Kč + doprava 100 Kč. Celá částka připadne vám.»; no guess about the shipping. */
export function PriceHint({ priceCzk }: { priceCzk: number | null }) {
  const config = useQuery({ queryKey: ['config'], queryFn: fetchConfig, staleTime: Infinity });
  if (priceCzk === null) return null;
  const shipping = config.data ? ` + doprava ${formatCzk(config.data.shippingFeeCzk)}` : '';
  return (
    <Text variant="footnote" tone="secondary" testID="price-hint">
      {`Kupující zaplatí ${formatCzk(priceCzk)}${shipping}. Celá částka připadne vám.`}
    </Text>
  );
}

export function ErrorText({ text }: { text: string }) {
  return (
    <Text variant="footnote" tone="danger" accessibilityRole="alert">
      {text}
    </Text>
  );
}

type FieldProps = { value: string; onChange: (value: string) => void };

/** The price in whole crowns with what the buyer pays under it. */
export function PriceField({
  value,
  onChange,
  onBlur,
  error,
}: FieldProps & { onBlur?: () => void; error: string | null }) {
  return (
    <>
      <Input
        testID="price"
        label="Cena"
        suffix="Kč"
        keyboardType="number-pad"
        value={groupedPrice(value)}
        onChangeText={(text) => {
          onChange(priceDigits(text));
        }}
        error={error}
        {...(onBlur ? { onBlur } : {})}
      />
      <PriceHint priceCzk={priceOf({ price: value })} />
    </>
  );
}

export function DescriptionField({ value, onChange }: FieldProps) {
  return (
    <Input
      testID="description"
      label="Popis (nepovinné)"
      value={value}
      onChangeText={onChange}
      multiline
      maxLength={LISTING_DESCRIPTION_MAX}
      placeholder="Např. nošené dvakrát, bez vad, původní tkaničky."
      helper={`${value.length}/${LISTING_DESCRIPTION_MAX}`}
    />
  );
}
