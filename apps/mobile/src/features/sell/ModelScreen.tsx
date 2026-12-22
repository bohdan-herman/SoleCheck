import type { Product } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, View } from 'react-native';
import { ApiError } from '../../api/client';
import { fetchModels } from '../../api/catalog';
import { errorNotice } from '../../api/error-notice';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { SearchXIcon, WifiOffIcon } from '../../ui/icons';
import { SearchField } from '../../ui/SearchField';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import { useDebounced } from '../../ui/useDebounced';
import { useListing } from '../listing-detail/useListing';
import { Thumb } from './Thumb';
import { useSelling } from './useSelling';
import { WizardScreen } from './WizardScreen';

const DEBOUNCE_MS = 300;
const MIN_SEARCH = 2;
const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

type RowProps = { product: Product; busy: boolean; disabled: boolean; onPress: () => void };

function ModelRow({ product, busy, disabled, onPress }: RowProps) {
  const colors = useColors();
  const name = `${product.brand} ${product.model}`;
  return (
    <Pressable
      testID={`model-${product.id}`}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${product.colorway}, SKU ${product.sku}`}
      accessibilityState={{ disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[3], paddingVertical: spacing[2] }}
    >
      <Thumb uri={product.imageUrl} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{name}</Text>
        <Text variant="footnote" tone="secondary">
          {`${product.colorway} · ${product.sku}`}
        </Text>
      </View>
      {busy ? <ActivityIndicator color={colors.text.primary} /> : null}
    </Pressable>
  );
}

/**
 * P1 Model: choosing one makes the draft, so it is on the server from the
 * first step (plan.md M3.3). With `listingId` it changes the model of a draft.
 */
export function ModelScreen({ listingId }: { listingId?: string | undefined }) {
  if (listingId === undefined) return <Models />;
  return <ChangeModel listingId={listingId} />;
}

function ChangeModel({ listingId }: { listingId: string }) {
  const { query } = useListing(listingId);
  const { update } = useSelling();
  const listing = query.data;
  return (
    <Models
      ready={listing !== undefined}
      choose={async (product) => {
        if (listing && listing.product.id !== product.id) await update(listing, { productId: product.id });
        return listingId;
      }}
    />
  );
}

type ModelsProps = {
  ready?: boolean;
  /** Returns the draft to go on with; by default a new one. */
  choose?: (product: Product) => Promise<string>;
};

function Models({ ready = true, choose }: ModelsProps) {
  const router = useRouter();
  const online = useOnline();
  const toast = useToast();
  const { create } = useSelling();
  const [search, setSearch] = useState('');
  const [chosen, setChosen] = useState<string | null>(null);
  const typed = useDebounced(search.trim(), DEBOUNCE_MS);
  const q = typed.length >= MIN_SEARCH ? typed : '';
  const query = useInfiniteQuery({
    queryKey: ['models', [], q],
    queryFn: ({ pageParam }) => fetchModels([], q, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const { hasNextPage, isFetching, isFetchNextPageError } = query;

  async function start(product: Product) {
    setChosen(product.id);
    try {
      const id = choose ? await choose(product) : (await create(product.id)).id;
      const details = { pathname: '/sell/details', params: { listingId: id } } as const;
      // The search is done: «back» must not lead here and make a second draft.
      if (choose) router.dismissTo(details);
      else router.replace(details);
    } catch (error) {
      setChosen(null);
      if (error instanceof ApiError && error.code === 'email_not_verified') router.push('/verify-required');
      else toast(errorNotice(error).text);
    }
  }

  const nothing = () => {
    if (query.data) {
      return (
        <EmptyState
          testID="models-empty"
          icon={SearchXIcon}
          title="Model v katalogu zatím není"
          text="Katalog modelů průběžně doplňujeme. Zkuste hledat podle SKU z krabice."
        />
      );
    }
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return (
      <Skeleton>
        <View style={{ gap: spacing[3], paddingTop: spacing[2] }}>
          {SKELETON_ROWS.map((row) => (
            <SkeletonBlock key={row} height={56} rounded="md" />
          ))}
        </View>
      </Skeleton>
    );
  };

  return (
    <WizardScreen step={1} scroll={false} testID="sell-model">
      <View style={{ paddingHorizontal: layout.gutter, paddingBottom: spacing[2] }}>
        <SearchField
          testID="model-search"
          value={search}
          onChangeText={setSearch}
          onClear={() => {
            setSearch('');
          }}
          placeholder="Hledat model nebo SKU"
          autoFocus
        />
      </View>
      <FlatList
        data={query.data?.pages.flatMap((page) => page.items) ?? []}
        keyExtractor={({ id }) => id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ paddingHorizontal: layout.gutter }}
        onEndReached={() => {
          if (hasNextPage && !isFetching && !isFetchNextPageError) void query.fetchNextPage();
        }}
        ListEmptyComponent={nothing()}
        ListFooterComponent={
          isFetchNextPageError ? (
            <TextButton label="Zkusit znovu" onPress={() => void query.fetchNextPage()} />
          ) : undefined
        }
        renderItem={({ item }) => (
          <ModelRow
            product={item}
            busy={chosen === item.id}
            disabled={chosen !== null || !online || !ready}
            onPress={() => void start(item)}
          />
        )}
      />
    </WizardScreen>
  );
}
