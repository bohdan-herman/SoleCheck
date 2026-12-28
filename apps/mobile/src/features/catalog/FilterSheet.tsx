import type { Facets } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { countCs } from '@solecheck/domain';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useCallback, useState, type ReactNode } from 'react';
import { Alert, ScrollView, View } from 'react-native';
import { errorNotice } from '../../api/error-notice';
import { fetchFacets, fetchTotal } from '../../api/catalog';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { useCatalogStore } from '../../state/catalog';
import { usePreferences } from '../../state/preferences';
import { MAX_SAVED_FILTERS, useSavedFilters } from '../../state/saved-filters';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import { BookmarkPlusIcon, WifiOffIcon, XIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useToast } from '../../ui/Toast';
import { useDebounced } from '../../ui/useDebounced';
import { BrandPicker } from './BrandPicker';
import {
  EMPTY_FILTER,
  filterChips,
  MAX_FILTER_VALUES,
  normalisePrice,
  toggleValue,
  toSearchParams,
  withBrands,
  type CatalogFilter,
} from './filter';
import { FilterSections, type PickerName } from './FilterSections';
import { ModelPicker } from './ModelPicker';
import { priceBounds } from './PriceSection';
import { YearPicker } from './YearPicker';

const COUNT_DEBOUNCE_MS = 300;
const SKELETON_SECTIONS = [0, 1, 2, 3];

function FacetsSkeleton() {
  return (
    <Skeleton testID="filter-loading">
      <View style={{ gap: spacing[6] }}>
        {SKELETON_SECTIONS.map((section) => (
          <View key={section} style={{ gap: spacing[3] }}>
            <SkeletonBlock height={spacing[5]} width="30%" />
            <SkeletonBlock height={layout.inputHeight} rounded="md" />
          </View>
        ))}
      </View>
    </Skeleton>
  );
}

/** «Zobrazit 128 párů» follows the draft; it applies the draft whether or not the number has arrived. */
function useDraftTotal(draft: CatalogFilter) {
  const q = useCatalogStore((state) => state.q);
  const params = toSearchParams({ q, filter: draft, sort: 'newest' });
  const settled = useDebounced(params, COUNT_DEBOUNCE_MS);
  const query = useQuery({ queryKey: ['listings-total', settled], queryFn: () => fetchTotal(settled) });
  const counting = settled !== params || query.isFetching;
  return { counting, total: query.isError ? null : (query.data ?? null) };
}

function showLabel(total: number | null, counting: boolean, online: boolean): string {
  if (!online) return 'Zobrazit výsledky';
  if (counting) return 'Zobrazit…';
  if (total === null) return 'Zobrazit výsledky';
  return total === 0 ? 'Žádné páry neodpovídají' : `Zobrazit ${countCs(total, 'pair')}`;
}

function FilterForm({ facets }: { facets: Facets }) {
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const setFilter = useCatalogStore((state) => state.setFilter);
  const save = useSavedFilters((state) => state.save);
  // Changes stay in the sheet: closing it any other way leaves C1 as it was.
  const [draft, setDraft] = useState(() => {
    const { filter } = useCatalogStore.getState();
    // With no size chosen yet, sizes are offered in the system of U10.
    return filter.sizes.length > 0 ? filter : { ...filter, sizeSystem: usePreferences.getState().sizeSystem };
  });
  const [picker, setPicker] = useState<PickerName | null>(null);
  const closePicker = useCallback(() => {
    setPicker(null);
  }, []);

  const bounds = priceBounds(facets.price);
  // A price still being typed may be upside down; what leaves the sheet never is.
  const settledDraft = normalisePrice(draft, bounds);
  const { total, counting } = useDraftTotal(settledDraft);
  const nothingChosen = filterChips(settledDraft).length === 0;
  const noPairs = online && !counting && total === 0;

  const onFull = () => {
    toast(`Vybrat můžete nejvýš ${MAX_FILTER_VALUES} hodnot.`);
  };
  const clear = () => {
    setDraft({ ...EMPTY_FILTER, sizeSystem: draft.sizeSystem });
    toast('Filtr vymazán', {
      label: 'Zpět',
      onPress: () => {
        setDraft(draft);
      },
    });
  };
  const saveDraft = async () => {
    try {
      const result = await save(settledDraft);
      if (result === 'saved') toast('Filtr uložen');
      else if (result === 'duplicate') toast('Tento filtr už máte uložený');
      else {
        Alert.alert(`Máte ${MAX_SAVED_FILTERS} uložených filtrů`, 'Smažte některý starší.', [
          { text: 'Zrušit', style: 'cancel' },
          {
            text: 'Zobrazit uložené',
            onPress: () => {
              router.push('/saved-filters');
            },
          },
        ]);
      }
    } catch (error) {
      toast(errorNotice(error).text);
    }
  };

  if (picker === 'brand') {
    return (
      <BrandPicker
        brands={facets.brands}
        selected={draft.brands}
        onBack={closePicker}
        onToggle={(brand) => {
          const brands = toggleValue(draft.brands, brand);
          if (brands) setDraft(withBrands(draft, brands));
          else onFull();
        }}
      />
    );
  }
  if (picker === 'model') {
    return (
      <ModelPicker
        brands={draft.brands}
        selected={draft.models}
        onBack={closePicker}
        onToggle={(model) => {
          // By id: the same model comes as another object with every answer.
          const chosen = draft.models.find(({ id }) => id === model.id) ?? model;
          const models = toggleValue(draft.models, chosen);
          if (models) setDraft({ ...draft, models });
          else onFull();
        }}
      />
    );
  }
  const { min: firstYear, max: lastYear } = facets.releaseYears;
  if ((picker === 'yearMin' || picker === 'yearMax') && firstYear !== null && lastYear !== null) {
    const from = picker === 'yearMin';
    // Each list ends at the other choice, so the years cannot cross.
    const range = from
      ? { min: firstYear, max: draft.releaseYearMax ?? lastYear }
      : { min: draft.releaseYearMin ?? firstYear, max: lastYear };
    return (
      <YearPicker
        title={from ? 'Rok vydání od' : 'Rok vydání do'}
        range={range}
        selected={from ? draft.releaseYearMin : draft.releaseYearMax}
        onBack={closePicker}
        onSelect={(year) => {
          setDraft({ ...draft, [from ? 'releaseYearMin' : 'releaseYearMax']: year });
        }}
      />
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <SheetHeader
        action={
          <TextButton testID="filter-clear" label="Vymazat vše" onPress={clear} disabled={nothingChosen} />
        }
      />
      <ScrollView
        testID="filter-sections"
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={{ padding: layout.gutter, paddingBottom: spacing[8] }}
      >
        <FilterSections
          filter={draft}
          facets={facets}
          bounds={bounds}
          onChange={setDraft}
          onOpen={setPicker}
          onFull={onFull}
        />
      </ScrollView>
      <BottomBar
        secondary={
          <Button
            testID="filter-save"
            label="Uložit"
            icon={BookmarkPlusIcon}
            variant="secondary"
            onPress={() => void saveDraft()}
            disabled={nothingChosen}
          />
        }
        primary={
          <Button
            testID="filter-show"
            label={showLabel(total, counting, online)}
            busy={online && counting}
            onPress={() => {
              setFilter(settledDraft);
              router.back();
            }}
            disabled={!online || noPairs}
          />
        }
      >
        {noPairs || !online ? (
          <Text variant="footnote" tone="secondary" align="center">
            {online ? 'Zkuste zmírnit filtr' : OFFLINE_HINT}
          </Text>
        ) : null}
      </BottomBar>
    </View>
  );
}

function SheetHeader({ action }: { action?: ReactNode }) {
  const router = useRouter();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[2],
        paddingHorizontal: spacing[2],
        paddingRight: layout.gutter,
        paddingTop: spacing[4],
      }}
    >
      <IconButton
        testID="filter-close"
        icon={XIcon}
        label="Zavřít"
        onPress={() => {
          router.back();
        }}
      />
      <View style={{ flex: 1 }}>
        <Text variant="title2" accessibilityRole="header">
          Filtr
        </Text>
      </View>
      {action}
    </View>
  );
}

/** C2 Filtr: a draft of the filter over the values the catalogue offers now. */
export function FilterSheet() {
  const online = useOnline();
  const facets = useQuery({ queryKey: ['facets'], queryFn: fetchFacets });
  if (facets.data) return <FilterForm facets={facets.data} />;
  return (
    <View style={{ flex: 1 }}>
      <SheetHeader />
      <View style={{ padding: layout.gutter }}>
        {facets.isError ? (
          <ErrorState testID="filter-error" error={facets.error} onRetry={() => void facets.refetch()} />
        ) : online ? (
          <FacetsSkeleton />
        ) : (
          <EmptyState icon={WifiOffIcon} title="Filtr se načte, až budete online." />
        )}
      </View>
    </View>
  );
}
