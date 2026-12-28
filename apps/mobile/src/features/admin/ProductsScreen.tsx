import type { Product } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { countCs } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import type { ProductsFilter } from '../../api/admin';
import { Badge } from '../../ui/Badge';
import { ChipRow } from '../../ui/ChipRow';
import { EmptyState } from '../../ui/EmptyState';
import { Feed } from '../../ui/Feed';
import { SearchXIcon } from '../../ui/icons';
import { PressableCard } from '../../ui/PressableCard';
import { SearchField } from '../../ui/SearchField';
import { SwitchRow } from '../../ui/SwitchRow';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { TitledScreen } from '../../ui/TitledScreen';
import { useDebounced } from '../../ui/useDebounced';
import { Thumb } from '../sell/Thumb';
import { useBrands, useProducts } from './useProducts';

const DEBOUNCE_MS = 300;
const MIN_SEARCH = 2;
const THUMB = 48;

function ProductRow({ product, onPress }: { product: Product; onPress: () => void }) {
  const { id, brand, model, colorway, sku, releaseDate, imageUrl, isArchived } = product;
  const title = `${brand} ${model} · ${colorway}`;
  const facts = [
    sku,
    ...(releaseDate === null ? [] : [releaseDate.slice(0, 4)]),
    countCs(product.activeListingsCount ?? 0, 'listing'),
  ].join(' · ');
  return (
    <PressableCard
      testID={`product-${id}`}
      label={[title, facts, ...(isArchived ? ['Archiv'] : [])].join(', ')}
      onPress={onPress}
    >
      <Thumb uri={imageUrl} size={THUMB} />
      <View style={{ flex: 1, gap: spacing[1] }}>
        <Text variant="bodyStrong">{title}</Text>
        <Text variant="footnote" tone="secondary">
          {facts}
        </Text>
      </View>
      {isArchived ? <Badge label="Archiv" /> : null}
    </PressableCard>
  );
}

function Products({ filter }: { filter: ProductsFilter }) {
  const router = useRouter();
  const { query, products } = useProducts(filter);
  return (
    <Feed
      query={query}
      items={products}
      empty={<EmptyState testID="products-empty" icon={SearchXIcon} title="Nic jsme nenašli" />}
      renderItem={(product) => (
        <ProductRow
          product={product}
          onPress={() => {
            router.push({ pathname: '/admin/products/[productId]', params: { productId: product.id } });
          }}
        />
      )}
    />
  );
}

/** AD7 Katalog modelů (design.md § 6.7). */
export function ProductsScreen() {
  const router = useRouter();
  const brands = useBrands();
  const [search, setSearch] = useState('');
  const [brand, setBrand] = useState<string | null>(null);
  const [includeArchived, setIncludeArchived] = useState(false);
  const typed = useDebounced(search.trim(), DEBOUNCE_MS);
  const filter = { q: typed.length >= MIN_SEARCH ? typed : '', brand, includeArchived };
  return (
    <TitledScreen
      title="Katalog modelů"
      testID="admin-products-screen"
      action={
        <TextButton
          testID="add-product"
          label="Přidat model"
          onPress={() => {
            router.push({ pathname: '/admin/products/[productId]', params: { productId: 'new' } });
          }}
        />
      }
    >
      <View style={{ paddingHorizontal: layout.gutter, paddingTop: spacing[3] }}>
        <SearchField
          testID="product-search"
          value={search}
          onChangeText={setSearch}
          onClear={() => {
            setSearch('');
          }}
          placeholder="Hledat model nebo SKU"
        />
      </View>
      {brands.length === 0 ? null : (
        <ChipRow
          name="brand"
          options={[{ value: null, label: 'Vše' }, ...brands.map((name) => ({ value: name, label: name }))]}
          value={brand}
          onChange={setBrand}
        />
      )}
      <View style={{ paddingHorizontal: layout.gutter }}>
        <SwitchRow
          testID="show-archived"
          label="Zobrazit archivované"
          value={includeArchived}
          onChange={setIncludeArchived}
        />
      </View>
      <Products key={JSON.stringify(filter)} filter={filter} />
    </TitledScreen>
  );
}
