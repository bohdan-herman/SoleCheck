import { PrimaryColor, ProductCategory, ProductGender, type Product } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { CATEGORY_LABELS, GENDER_LABELS } from '../../labels/catalog';
import { preparePhoto, type PreparedPhoto } from '../../media/compress';
import { UNREADABLE_PHOTO } from '../../media/errors';
import { usePhotoSources } from '../../media/usePhotoSources';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { useActionMenu } from '../../ui/ActionMenu';
import { Banner } from '../../ui/Banner';
import { FilterChip } from '../../ui/Chip';
import { ColorSwatch } from '../../ui/ColorSwatch';
import { DateField } from '../../ui/DateField';
import { DetailFrame } from '../../ui/DetailFrame';
import { FormScreen } from '../../ui/FormScreen';
import { Input } from '../../ui/Input';
import { SwitchRow } from '../../ui/SwitchRow';
import { Text } from '../../ui/Text';
import { PhotoSlot } from '../sell/PhotoSlot';
import type { SlotUpload } from '../sell/usePhotoUploads';
import { formOf, inputOf, isSkuWrong, type ProductForm } from './product-form';
import { useBrands, useProduct, useProductSave } from './useProducts';

const PHOTO = 'Fotka modelu';
const SLOT = 160;
const SKU_RULE = '3–30 znaků: písmena, číslice, mezera a pomlčka.';

function Field({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View accessibilityLabel={title} style={{ gap: spacing[2] }}>
      <Text variant="subhead">{title}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>{children}</View>
    </View>
  );
}

type ChoicesProps<T extends string> = {
  title: string;
  options: readonly T[];
  labels: Readonly<Record<T, string>>;
  value: T | null;
  onChange: (value: T) => void;
};

function Choices<T extends string>({ title, options, labels, value, onChange }: ChoicesProps<T>) {
  return (
    <Field title={title}>
      {options.map((option) => (
        <FilterChip
          key={option}
          testID={`choice-${option}`}
          label={labels[option]}
          selected={option === value}
          onPress={() => {
            onChange(option);
          }}
        />
      ))}
    </Field>
  );
}

function BrandField({ value, onChange }: { value: string; onChange: (brand: string) => void }) {
  const [initial] = useState(value);
  const [isNew, setIsNew] = useState(false);
  const brands = [...new Set([...(initial === '' ? [] : [initial]), ...useBrands()])];
  return (
    <>
      <Field title="Značka">
        {brands.map((brand) => (
          <FilterChip
            key={brand}
            testID={`brand-${brand}`}
            label={brand}
            selected={!isNew && brand === value}
            onPress={() => {
              setIsNew(false);
              onChange(brand);
            }}
          />
        ))}
        <FilterChip
          testID="brand-new"
          label="Nová značka"
          selected={isNew}
          onPress={() => {
            setIsNew(true);
            onChange('');
          }}
        />
      </Field>
      {isNew ? (
        <Input testID="new-brand" label="Nová značka" value={value} onChangeText={onChange} maxLength={50} />
      ) : null}
    </>
  );
}

type ChosenPhoto = { slot: SlotUpload; prepared: PreparedPhoto | null };

function usePhoto() {
  const [photo, setPhoto] = useState<ChosenPhoto | null>(null);
  const sources = usePhotoSources();
  const items = sources((picked) => {
    const { uri } = picked;
    setPhoto({ slot: { phase: 'sending', uri }, prepared: null });
    preparePhoto(picked).then(
      (prepared) => {
        setPhoto({ slot: { phase: 'chosen', uri: prepared.uri }, prepared });
      },
      () => {
        setPhoto({
          slot: { phase: 'failed', uri, message: UNREADABLE_PHOTO, prepared: null },
          prepared: null,
        });
      },
    );
  });
  return { photo, items };
}

function Form({ product }: { product: Product | null }) {
  const router = useRouter();
  const online = useOnline();
  const [form, setForm] = useState(() => formOf(product));
  const [skuError, setSkuError] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const { photo, items } = usePhoto();
  const { menu, openMenu } = useActionMenu();
  const { busy, save } = useProductSave(product);
  const input = inputOf(form);
  const change = (part: Partial<ProductForm>) => {
    setForm((current) => ({ ...current, ...part }));
  };
  const leave = () => {
    if (router.canGoBack()) router.back();
    else router.dismissTo('/admin/products');
  };

  async function send() {
    if (!input) return;
    setFailure(null);
    const result = await save({ input, isArchived: form.isArchived, photo: photo?.prepared ?? null });
    if (result === null) return;
    if (result.outcome === 'done') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      leave();
    } else if (result.code === 'sku_taken') setSkuError(result.text);
    else setFailure(result.text);
  }

  // A photo that is still being prepared, or could not be read, must not be left out in silence.
  const isPhotoReady = photo === null || photo.prepared !== null;
  return (
    <FormScreen
      testID="product-form"
      onBack={leave}
      action={{
        testID: 'save-product',
        label: 'Uložit',
        disabled: !input || !isPhotoReady || busy || !online,
        onPress: () => void send(),
      }}
    >
      <Text variant="title1" accessibilityRole="header">
        Model
      </Text>
      {online ? null : (
        <Text variant="footnote" tone="secondary">
          {OFFLINE_HINT}
        </Text>
      )}
      {failure === null ? null : <Banner tone="danger" text={failure} testID="save-failed" />}
      <BrandField
        value={form.brand}
        onChange={(brand) => {
          change({ brand });
        }}
      />
      <Input
        testID="model"
        label="Model"
        value={form.model}
        maxLength={100}
        onChangeText={(model) => {
          change({ model });
        }}
      />
      <Input
        testID="colorway"
        label="Barevné provedení"
        value={form.colorway}
        maxLength={100}
        onChangeText={(colorway) => {
          change({ colorway });
        }}
      />
      <Field title="Hlavní barva">
        {PrimaryColor.options.map((color) => (
          <ColorSwatch
            key={color}
            color={color}
            selected={color === form.primaryColor}
            dimmed={false}
            onPress={() => {
              change({ primaryColor: color });
            }}
          />
        ))}
      </Field>
      <Choices
        title="Kategorie"
        options={ProductCategory.options}
        labels={CATEGORY_LABELS}
        value={form.category}
        onChange={(category) => {
          change({ category });
        }}
      />
      <Choices
        title="Pohlaví"
        options={ProductGender.options}
        labels={GENDER_LABELS}
        value={form.gender}
        onChange={(gender) => {
          change({ gender });
        }}
      />
      <Input
        testID="sku"
        label="SKU"
        value={form.sku}
        maxLength={30}
        autoCapitalize="characters"
        autoCorrect={false}
        error={skuError ?? (isSkuWrong(form.sku) ? SKU_RULE : null)}
        onChangeText={(sku) => {
          setSkuError(null);
          change({ sku });
        }}
      />
      <DateField
        testID="release-date"
        label="Datum vydání (nepovinné)"
        value={form.releaseDate}
        onChange={(releaseDate) => {
          change({ releaseDate });
        }}
      />
      <View style={{ width: SLOT, maxWidth: layout.maxContentWidth }}>
        <PhotoSlot
          angle="side"
          title={PHOTO}
          uri={product?.imageUrl ?? null}
          upload={photo?.slot}
          remark={null}
          disabled={busy}
          onPress={() => {
            openMenu({ title: PHOTO, items });
          }}
        />
      </View>
      {photo?.slot.phase === 'failed' ? (
        <Text variant="footnote" tone="danger" accessibilityRole="alert">
          {photo.slot.message}
        </Text>
      ) : null}
      {product ? (
        <SwitchRow
          testID="archive"
          label="Archivovat (nelze vybrat při prodeji)"
          value={form.isArchived}
          onChange={(isArchived) => {
            change({ isArchived });
          }}
        />
      ) : null}
      {menu}
    </FormScreen>
  );
}

function ExistingProduct({ productId }: { productId: string }) {
  const query = useProduct(productId);
  if (query.data) return <Form product={query.data} />;
  return (
    <DetailFrame title="Model" testID="admin-product" name="product" query={query} actions={() => null}>
      {() => null}
    </DetailFrame>
  );
}

/** AD8 Model (design.md § 6.7); `new` makes one. */
export function ProductScreen({ productId }: { productId: string }) {
  return productId === 'new' ? <Form product={null} /> : <ExistingProduct productId={productId} />;
}
