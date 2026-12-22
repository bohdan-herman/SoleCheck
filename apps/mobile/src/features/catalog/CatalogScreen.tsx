import type { ListingCard as ListingCardData } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { countCs } from '@solecheck/domain';
import { FlashList, type FlashListRef } from '@shopify/flash-list';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { SafeAreaView } from 'react-native-safe-area-context';
import { errorNotice } from '../../api/error-notice';
import { SORT_LABELS } from '../../labels/catalog';
import { useOnline } from '../../net/online';
import { useCatalogStore } from '../../state/catalog';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { IconButton } from '../../ui/IconButton';
import {
  BookmarkIcon,
  ChevronDownIcon,
  PackageOpenIcon,
  SearchXIcon,
  SlidersHorizontalIcon,
  WifiOffIcon,
} from '../../ui/icons';
import { OfflineBanner } from '../../ui/OfflineBanner';
import { SearchField } from '../../ui/SearchField';
import { SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import { EMPTY_FILTER, filterChips, toSearchParams } from './filter';
import { FilterChips } from './FilterChips';
import { ListingCard, ListingCardSkeleton } from './ListingCard';
import { useListings } from './useListings';
import { Wordmark } from './Wordmark';

const SEARCH_DEBOUNCE_MS = 300;
const FIRST_LOAD_SKELETONS = 6;
const NEXT_PAGE_SKELETONS = 2;
/** design.md § 9: from here two columns no longer fit the text. */
const ONE_COLUMN_FONT_SCALE = 1.6;

type Cell = { kind: 'card'; card: ListingCardData } | { kind: 'skeleton'; key: string };

const skeletons = (count: number): Cell[] =>
  Array.from({ length: count }, (_, index) => ({ kind: 'skeleton', key: `skeleton-${index}` }));

/** Two columns on a phone, three or four on a wide screen (design.md § 7.4). */
function useColumns(): number {
  const { width, fontScale } = useWindowDimensions();
  if (fontScale >= ONE_COLUMN_FONT_SCALE) return 1;
  if (width < 600) return 2;
  return width < 840 ? 3 : 4;
}

/** Commits the typed search after a pause, or at once from the keyboard. */
function useDebouncedSearch(): void {
  const searchText = useCatalogStore((state) => state.searchText);
  const commitSearch = useCatalogStore((state) => state.commitSearch);
  useEffect(() => {
    const timer = setTimeout(commitSearch, SEARCH_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [searchText, commitSearch]);
}

function NothingFound() {
  const router = useRouter();
  const { q, filter, setFilter, clearSearch } = useCatalogStore();
  if (filterChips(filter).length > 0) {
    return (
      <EmptyState
        testID="catalog-no-match"
        icon={SearchXIcon}
        title="Nic jsme nenašli"
        text="Zkuste upravit filtr nebo hledaný výraz."
        action={{
          label: 'Zrušit filtry',
          onPress: () => {
            setFilter(EMPTY_FILTER);
          },
        }}
      />
    );
  }
  if (q !== '') {
    return (
      <EmptyState
        testID="catalog-no-match"
        icon={SearchXIcon}
        title="Nic jsme nenašli"
        text="Zkuste jiný výraz."
        action={{ label: 'Zrušit hledání', onPress: clearSearch }}
      />
    );
  }
  return (
    <EmptyState
      testID="catalog-empty"
      icon={PackageOpenIcon}
      title="Zatím tu nic není"
      text="Buďte první, kdo nabídne pár."
      action={{
        label: 'Prodat boty',
        onPress: () => {
          router.push('/sell');
        },
      }}
    />
  );
}

/** Opens C2; the badge counts the filters in effect, as many as there are chips. */
function FilterButton({ active }: { active: number }) {
  const router = useRouter();
  const colors = useColors();
  return (
    <View>
      <IconButton
        testID="catalog-filter"
        icon={SlidersHorizontalIcon}
        variant="inverse"
        label={active === 0 ? 'Filtr' : `Filtr, ${countCs(active, 'active')}`}
        onPress={() => {
          router.push('/filter');
        }}
      />
      {active === 0 ? null : (
        <View
          testID="catalog-filter-count"
          pointerEvents="none"
          style={{
            position: 'absolute',
            top: -spacing[1],
            right: -spacing[1],
            minWidth: spacing[5],
            minHeight: spacing[5],
            paddingHorizontal: spacing[1],
            borderRadius: radius.full,
            backgroundColor: colors.accent.solid,
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Text variant="badge" color={colors.accent.onSolid}>
            {active}
          </Text>
        </View>
      )}
    </View>
  );
}

/** C1 Katalog (design.md § 6.2): search, filters in effect, total, sort and the endless grid. */
export function CatalogScreen() {
  const colors = useColors();
  const router = useRouter();
  const toast = useToast();
  const online = useOnline();
  const columns = useColumns();
  const { searchText, q, filter, sort, setSearchText, commitSearch, clearSearch, setFilter } =
    useCatalogStore();
  useDebouncedSearch();
  const params = toSearchParams({ q, filter, sort });
  const { query, cards, total, refreshing, refresh } = useListings(params);
  const { hasNextPage, isFetching, isFetchingNextPage, isFetchNextPageError } = query;
  const loading = query.isPending && online;

  const list = useRef<FlashListRef<Cell>>(null);
  const scrollY = useSharedValue(0);
  const logoHeight = useSharedValue(0);
  const [headerHeight, setHeaderHeight] = useState(0);
  // The logo scrolls away with the list; search and filter stay at the top.
  const headerShift = useAnimatedStyle(() => ({
    transform: [{ translateY: -Math.min(Math.max(scrollY.get(), 0), logoHeight.get()) }],
  }));

  useEffect(() => {
    list.current?.scrollToOffset({ offset: 0, animated: false });
    scrollY.set(0);
  }, [params, scrollY]);

  useEffect(() => {
    if (total !== null) AccessibilityInfo.announceForAccessibility(countCs(total, 'pair'));
  }, [params, total]);

  const cells = useMemo<Cell[]>(() => {
    if (loading) return skeletons(FIRST_LOAD_SKELETONS);
    const loaded = cards.map((card): Cell => ({ kind: 'card', card }));
    return isFetchingNextPage ? [...loaded, ...skeletons(NEXT_PAGE_SKELETONS)] : loaded;
  }, [loading, cards, isFetchingNextPage]);

  const onRefresh = async () => {
    // Offline the request would wait for the network and the spinner with it.
    if (!online) return;
    const error = await refresh();
    if (error) toast(errorNotice(error).text);
  };

  const nothing = () => {
    if (query.data) return <NothingFound />;
    if (!online) {
      return (
        <EmptyState testID="catalog-offline" icon={WifiOffIcon} title="Katalog se načte, až budete online." />
      );
    }
    return <ErrorState testID="catalog-error" error={query.error} onRetry={() => void query.refetch()} />;
  };

  return (
    <SafeAreaView edges={['top']} style={{ flex: 1, backgroundColor: colors.bg.canvas }}>
      <View testID="catalog-screen" style={{ flex: 1, overflow: 'hidden' }}>
        <Animated.View
          onLayout={({ nativeEvent }) => {
            setHeaderHeight(nativeEvent.layout.height);
          }}
          style={[
            {
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              zIndex: 1,
              backgroundColor: colors.bg.canvas,
            },
            headerShift,
          ]}
        >
          <View
            onLayout={({ nativeEvent }) => {
              logoHeight.set(nativeEvent.layout.height);
            }}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              minHeight: layout.searchHeight,
              paddingHorizontal: layout.gutter,
            }}
          >
            <Wordmark />
            <IconButton
              testID="catalog-saved"
              icon={BookmarkIcon}
              label="Uložené filtry"
              onPress={() => {
                router.push('/saved-filters');
              }}
            />
          </View>
          <View
            style={{
              flexDirection: 'row',
              gap: spacing[2],
              paddingHorizontal: layout.gutter,
              paddingVertical: spacing[2],
            }}
          >
            <View style={{ flex: 1 }}>
              <SearchField
                testID="catalog-search"
                value={searchText}
                onChangeText={setSearchText}
                onClear={clearSearch}
                onSubmit={commitSearch}
                placeholder="Hledat model, značku, SKU…"
              />
            </View>
            <FilterButton active={filterChips(filter).length} />
          </View>
          <OfflineBanner />
        </Animated.View>
        <FlashList
          ref={list}
          testID="catalog-list"
          data={cells}
          // A change of columns needs new rows, not recycled ones.
          key={columns}
          numColumns={columns}
          keyExtractor={(cell) => (cell.kind === 'card' ? cell.card.id : cell.key)}
          getItemType={(cell) => cell.kind}
          renderItem={({ item }) => (
            <View style={{ paddingHorizontal: layout.gridGap / 2, paddingBottom: spacing[5] }}>
              {item.kind === 'card' ? <ListingCard listing={item.card} /> : <ListingCardSkeleton />}
            </View>
          )}
          contentContainerStyle={{
            paddingTop: headerHeight,
            paddingHorizontal: layout.gutter - layout.gridGap / 2,
            paddingBottom: spacing[6],
          }}
          ListHeaderComponent={
            // The chips scroll edge to edge, so this row undoes the list's own padding.
            <View style={{ marginHorizontal: layout.gridGap / 2 - layout.gutter, paddingBottom: spacing[2] }}>
              <FilterChips filter={filter} onChange={setFilter} />
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: layout.gutter,
                }}
              >
                {total === null ? (
                  <View style={{ width: '30%' }}>
                    {loading ? <SkeletonBlock height={spacing[4]} /> : null}
                  </View>
                ) : (
                  <Text variant="bodyStrong" testID="catalog-total">
                    {countCs(total, 'pair')}
                  </Text>
                )}
                <TextButton
                  testID="catalog-sort"
                  label={`Řadit: ${SORT_LABELS[sort]}`}
                  trailingIcon={ChevronDownIcon}
                  onPress={() => {
                    router.push('/sort');
                  }}
                />
              </View>
            </View>
          }
          ListEmptyComponent={nothing()}
          ListFooterComponent={
            isFetchNextPageError ? (
              <View testID="catalog-page-error" style={{ alignItems: 'center', padding: spacing[4] }}>
                <Text variant="callout" tone="secondary" align="center">
                  Další položky se nepodařilo načíst
                </Text>
                <TextButton label="Zkusit znovu" onPress={() => void query.fetchNextPage()} />
              </View>
            ) : null
          }
          onEndReached={() => {
            // After a failure only the button tries again, or the list would keep asking.
            if (hasNextPage && !isFetching && !isFetchNextPageError) void query.fetchNextPage();
          }}
          onEndReachedThreshold={0.5}
          refreshing={refreshing}
          onRefresh={() => void onRefresh()}
          progressViewOffset={headerHeight}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          onScroll={({ nativeEvent }) => {
            scrollY.set(nativeEvent.contentOffset.y);
          }}
        />
      </View>
    </SafeAreaView>
  );
}
