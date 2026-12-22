import { layout, spacing } from '@solecheck/design/tokens';
import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { FlatList, View } from 'react-native';
import { fetchModels } from '../../api/catalog';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { CheckboxRow } from '../../ui/ChoiceRow';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { SearchXIcon, WifiOffIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { TextButton } from '../../ui/TextButton';
import { useDebounced } from '../../ui/useDebounced';
import type { ModelChoice } from './filter';
import { PickerView } from './PickerView';

const DEBOUNCE_MS = 300;
const MIN_SEARCH = 2;
const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

type Props = {
  brands: readonly string[];
  selected: readonly ModelChoice[];
  onToggle: (model: ModelChoice) => void;
  onBack: () => void;
};

/** Models of the chosen brands from `GET /products`, the most offered first. */
export function ModelPicker({ brands, selected, onToggle, onBack }: Props) {
  const online = useOnline();
  const [search, setSearch] = useState('');
  const typed = useDebounced(search.trim(), DEBOUNCE_MS);
  const q = typed.length >= MIN_SEARCH ? typed : '';
  const query = useInfiniteQuery({
    queryKey: ['models', brands, q],
    queryFn: ({ pageParam }) => fetchModels(brands, q, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
  const { hasNextPage, isFetching, isFetchNextPageError } = query;

  const nothing = () => {
    if (query.data) return <EmptyState icon={SearchXIcon} title="Nic jsme nenašli" />;
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return (
      <Skeleton>
        <View style={{ gap: spacing[5], paddingTop: spacing[3] }}>
          {SKELETON_ROWS.map((row) => (
            <SkeletonBlock key={row} height={spacing[8]} />
          ))}
        </View>
      </Skeleton>
    );
  };

  return (
    <PickerView
      title="Model"
      onBack={onBack}
      search={{ value: search, onChange: setSearch, placeholder: 'Hledat model nebo SKU' }}
    >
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
        renderItem={({ item }) => {
          const label = `${item.model} ${item.colorway}`;
          return (
            <CheckboxRow
              testID={`model-${item.id}`}
              label={label}
              detail={`SKU ${item.sku}`}
              selected={selected.some((model) => model.id === item.id)}
              onPress={() => {
                onToggle({ id: item.id, brand: item.brand, label });
              }}
            />
          );
        }}
      />
    </PickerView>
  );
}
