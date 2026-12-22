import { PrimaryColor, ProductCategory, ProductGender, type Facets } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { fromEu, SIZE_SYSTEMS, type SizeSystem } from '@solecheck/domain';
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { CATEGORY_LABELS, CONDITION_LABELS, GENDER_LABELS } from '../../labels/catalog';
import { conditionLevel } from '../../labels/condition';
import { ActiveFilterChip, FilterChip } from '../../ui/Chip';
import { ColorSwatch } from '../../ui/ColorSwatch';
import { ChevronRightIcon } from '../../ui/icons';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { SizeChip } from '../../ui/SizeChip';
import { Slider } from '../../ui/Slider';
import { Text } from '../../ui/Text';
import { useColors } from '../../ui/theme';
import {
  priceLabel,
  toggleValue,
  withBrands,
  yearsLabel,
  type CatalogFilter,
  type ModelChoice,
  type PriceBounds,
} from './filter';
import { PriceSection } from './PriceSection';

const TOP_BRANDS = 6;
const SIZES_PER_ROW = 6;
const AI_SCALE = { min: 1, max: 10, step: 1 };

export type PickerName = 'brand' | 'model' | 'yearMin' | 'yearMax';

type SectionProps = { title: string; summary?: string | null; children: ReactNode };

function Section({ title, summary, children }: SectionProps) {
  return (
    <View style={{ gap: spacing[3] }}>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' }}>
        <Text variant="title3" accessibilityRole="header">
          {title}
        </Text>
        {summary ? (
          <Text variant="subhead" tone="secondary">
            {summary}
          </Text>
        ) : null}
      </View>
      {children}
    </View>
  );
}

const Wrap = ({ children }: { children: ReactNode }) => (
  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>{children}</View>
);

const countOf = (values: readonly unknown[]) => (values.length === 0 ? null : `Vybráno ${values.length}`);

type FieldRowProps = {
  label: string;
  value: string;
  onPress: () => void;
  disabled?: boolean;
  testID: string;
};

/** A field that opens a list instead of a keyboard. */
function FieldRow({ label, value, onPress, disabled = false, testID }: FieldRowProps) {
  const colors = useColors();
  const color = disabled ? colors.text.disabled : colors.text.primary;
  return (
    <Pressable
      testID={testID}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={`${label}, ${value}`}
      accessibilityState={{ disabled }}
      style={{
        minHeight: layout.inputHeight,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: disabled ? colors.border.default : colors.border.strong,
        paddingHorizontal: spacing[3],
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
      }}
    >
      <Text color={color}>{value}</Text>
      <ChevronRightIcon size={layout.iconSize.md} strokeWidth={layout.iconStroke} color={color} />
    </Pressable>
  );
}

/**
 * The sizes to offer: the EU ones people sell, relabelled for US and UK by the
 * chosen brands' charts, men's and women's together (design.md C2.3).
 */
export function offeredSizes(
  sizesEu: readonly number[],
  system: SizeSystem,
  brands: readonly string[],
): number[] {
  // No brand chosen: a brand without its own chart gets the default one.
  const charts = brands.length === 0 ? [''] : brands;
  const sizes = charts.flatMap((brand) =>
    sizesEu.flatMap((eu) => [fromEu(brand, system, eu, 'men'), fromEu(brand, system, eu, 'women')]),
  );
  return [...new Set(sizes)].filter((size) => size !== null).sort((a, b) => a - b);
}

function SizeGrid({
  filter,
  facets,
  onToggle,
}: {
  filter: CatalogFilter;
  facets: Facets;
  onToggle: (size: number) => void;
}) {
  const offered = offeredSizes(facets.sizesEu, filter.sizeSystem, filter.brands);
  // A size chosen earlier stays visible, or it could not be taken back here.
  const gone = filter.sizes.filter((size) => !offered.includes(size));
  const sizes = [...offered, ...gone].sort((a, b) => a - b);
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -spacing[1] }}>
      {sizes.map((size) => (
        <View key={size} style={{ width: `${100 / SIZES_PER_ROW}%`, minWidth: 56, padding: spacing[1] }}>
          <SizeChip
            system={filter.sizeSystem}
            size={size}
            selected={filter.sizes.includes(size)}
            unavailable={gone.includes(size)}
            onPress={() => {
              onToggle(size);
            }}
          />
        </View>
      ))}
    </View>
  );
}

type Props = {
  filter: CatalogFilter;
  facets: Facets;
  bounds: PriceBounds;
  onChange: (filter: CatalogFilter) => void;
  onOpen: (picker: PickerName) => void;
  /** A list already holds the most values the API takes. */
  onFull: () => void;
};

/** The ten sections of C2 in the order of the design; «typ prodeje» does not exist in the MVP. */
export function FilterSections({ filter, facets, bounds, onChange, onOpen, onFull }: Props) {
  const toggle = <T,>(values: readonly T[], value: T, apply: (next: T[]) => CatalogFilter) => {
    const next = toggleValue(values, value);
    if (next) onChange(apply(next));
    else onFull();
  };
  const moreBrands = facets.brands.length - TOP_BRANDS;
  const { min: firstYear, max: lastYear } = facets.releaseYears;
  const score = filter.minAiScore;
  const offeredColors = new Set(facets.colors.map(({ color }) => color));

  return (
    <View style={{ gap: spacing[6] }}>
      <Section title="Značka" summary={countOf(filter.brands)}>
        <Wrap>
          {facets.brands.slice(0, TOP_BRANDS).map(({ brand }) => (
            <FilterChip
              key={brand}
              label={brand}
              selected={filter.brands.includes(brand)}
              onPress={() => {
                toggle(filter.brands, brand, (brands) => withBrands(filter, brands));
              }}
            />
          ))}
          {moreBrands > 0 ? (
            <FilterChip
              testID="brands-more"
              label={`+ ${moreBrands}`}
              selected={false}
              onPress={() => {
                onOpen('brand');
              }}
            />
          ) : null}
        </Wrap>
      </Section>

      <Section title="Model" summary={countOf(filter.models)}>
        <FieldRow
          testID="open-models"
          label="Model"
          value="Hledat model nebo SKU"
          disabled={filter.brands.length === 0}
          onPress={() => {
            onOpen('model');
          }}
        />
        {filter.brands.length === 0 ? (
          <Text variant="footnote" tone="secondary">
            Nejdřív vyberte značku.
          </Text>
        ) : null}
        {filter.models.length > 0 ? (
          <Wrap>
            {filter.models.map((model: ModelChoice) => (
              <ActiveFilterChip
                key={model.id}
                label={model.label}
                onRemove={() => {
                  toggle(filter.models, model, (models) => ({ ...filter, models }));
                }}
              />
            ))}
          </Wrap>
        ) : null}
      </Section>

      <Section title="Velikost" summary={countOf(filter.sizes)}>
        <SegmentedControl
          testID="size-system"
          label="Systém velikostí"
          value={filter.sizeSystem}
          options={SIZE_SYSTEMS.map((system) => ({ value: system, label: system }))}
          onChange={(sizeSystem) => {
            // US 9 has no single EU size, so the chosen ones cannot be converted.
            onChange({ ...filter, sizeSystem, sizes: [] });
          }}
        />
        {filter.sizeSystem !== 'EU' && filter.brands.length === 0 ? (
          <Text variant="footnote" tone="secondary">
            US a UK velikosti se mezi značkami liší, výsledky přepočítáme podle značky.
          </Text>
        ) : null}
        <SizeGrid
          filter={filter}
          facets={facets}
          onToggle={(size) => {
            toggle(filter.sizes, size, (sizes) => ({ ...filter, sizes }));
          }}
        />
      </Section>

      <Section title="Cena" summary={priceLabel(filter.priceMin, filter.priceMax)}>
        <PriceSection filter={filter} bounds={bounds} onChange={onChange} />
      </Section>

      <Section title="Stav">
        <SegmentedControl
          testID="condition"
          label="Stav"
          value={filter.condition ?? 'any'}
          options={[
            { value: 'any', label: 'Vše' },
            { value: 'new', label: CONDITION_LABELS.new },
            { value: 'used', label: CONDITION_LABELS.used },
          ]}
          onChange={(condition) => {
            onChange({ ...filter, condition: condition === 'any' ? null : condition });
          }}
        />
      </Section>

      <Section title="AI známka stavu" summary={score === null ? 'Libovolná' : `min. ${score} / 10`}>
        <Slider
          testKey="ai"
          label="Nejnižší AI známka stavu"
          spoken={score === null ? 'Libovolná' : `min. ${score} z 10`}
          value={score ?? AI_SCALE.min}
          scale={AI_SCALE}
          onChange={(value) => {
            onChange({ ...filter, minAiScore: value === AI_SCALE.min ? null : value });
          }}
        />
        {score === null ? null : (
          <Text variant="footnote" tone="secondary">
            {`${score} = ${conditionLevel(score).word.toLowerCase()} stav`}
          </Text>
        )}
      </Section>

      <Section title="Barva" summary={countOf(filter.colors)}>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: spacing[3] }}>
          {PrimaryColor.options.map((color) => (
            <View key={color} style={{ width: '25%' }}>
              <ColorSwatch
                color={color}
                selected={filter.colors.includes(color)}
                dimmed={!offeredColors.has(color)}
                onPress={() => {
                  toggle(filter.colors, color, (colors) => ({ ...filter, colors }));
                }}
              />
            </View>
          ))}
        </View>
      </Section>

      <Section title="Kategorie" summary={countOf(filter.categories)}>
        <Wrap>
          {ProductCategory.options.map((category) => (
            <FilterChip
              key={category}
              label={CATEGORY_LABELS[category]}
              selected={filter.categories.includes(category)}
              onPress={() => {
                toggle(filter.categories, category, (categories) => ({ ...filter, categories }));
              }}
            />
          ))}
        </Wrap>
      </Section>

      <Section title="Pohlaví" summary={countOf(filter.genders)}>
        <Wrap>
          {ProductGender.options.map((gender) => (
            <FilterChip
              key={gender}
              label={GENDER_LABELS[gender]}
              selected={filter.genders.includes(gender)}
              onPress={() => {
                toggle(filter.genders, gender, (genders) => ({ ...filter, genders }));
              }}
            />
          ))}
        </Wrap>
      </Section>

      {firstYear === null || lastYear === null ? null : (
        <Section title="Rok vydání" summary={yearsLabel(filter.releaseYearMin, filter.releaseYearMax)}>
          <View style={{ flexDirection: 'row', gap: spacing[3] }}>
            {(
              [
                ['yearMin', 'Od', filter.releaseYearMin],
                ['yearMax', 'Do', filter.releaseYearMax],
              ] as const
            ).map(([picker, label, year]) => (
              <View key={picker} style={{ flex: 1, gap: spacing[1] }}>
                <Text variant="subhead">{label}</Text>
                <FieldRow
                  testID={`open-${picker}`}
                  label={`Rok vydání ${label.toLowerCase()}`}
                  value={year === null ? 'Libovolný' : String(year)}
                  onPress={() => {
                    onOpen(picker);
                  }}
                />
              </View>
            ))}
          </View>
        </Section>
      )}
    </View>
  );
}
