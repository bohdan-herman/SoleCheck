import type { ListingDetail } from '@solecheck/contracts';
import { radius, spacing } from '@solecheck/design/tokens';
import {
  formatCzk,
  formatSize,
  fromEu,
  LISTING_DESCRIPTION_MAX,
  SIZE_EU_MAX,
  SIZE_EU_MIN,
} from '@solecheck/domain';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useRef, useState, type ReactNode } from 'react';
import { View, type ScrollViewInstance } from 'react-native';
import { fetchConfig } from '../../api/catalog';
import { errorNotice, type Notice } from '../../api/error-notice';
import { CONDITION_LABELS } from '../../labels/catalog';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { FilterChip } from '../../ui/Chip';
import { Input } from '../../ui/Input';
import { SegmentedControl } from '../../ui/SegmentedControl';
import { SizeChip } from '../../ui/SizeChip';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import {
  detailsPatch,
  FIELD_ERRORS,
  formOf,
  GRID_SIZES,
  groupedPrice,
  missingFields,
  priceDigits,
  priceOf,
  sizeOf,
  type DetailsField,
  type DetailsForm,
} from './draft';
import { DraftLoader } from './DraftLoader';
import { Thumb } from './Thumb';
import { useSelling } from './useSelling';
import { WizardScreen } from './WizardScreen';

const CONDITIONS = [
  { value: 'new', label: CONDITION_LABELS.new },
  { value: 'used', label: CONDITION_LABELS.used },
] as const;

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

function sizeHint(listing: ListingDetail, sizeEu: number | null): string | null {
  if (sizeEu === null) return null;
  const { brand, gender } = listing.product;
  const others = (['US', 'UK'] as const).flatMap((system) => {
    const size = fromEu(brand, system, sizeEu, gender);
    return size === null ? [] : [formatSize(system, size)];
  });
  return others.length === 0 ? null : `${others.join(' · ')} pro ${brand}`;
}

function ModelCard({ product, onChange }: { product: ListingDetail['product']; onChange: () => void }) {
  const colors = useColors();
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing[3],
        padding: spacing[3],
        borderRadius: radius.lg,
        backgroundColor: colors.bg.raised,
      }}
    >
      <Thumb uri={product.imageUrl} />
      <View style={{ flex: 1 }}>
        <Text variant="bodyStrong">{`${product.brand} ${product.model}`}</Text>
        <Text variant="footnote" tone="secondary">
          {`${product.colorway} · ${product.sku}`}
        </Text>
      </View>
      <TextButton testID="change-model" label="Změnit" onPress={onChange} />
    </View>
  );
}

/** P2 Detaily (design.md § 6.3). */
export function DetailsScreen({ listingId }: { listingId: string }) {
  return (
    <DraftLoader listingId={listingId} step={2}>
      {(listing) => <DetailsEditor key={listing.id} listing={listing} />}
    </DraftLoader>
  );
}

function DetailsEditor({ listing }: { listing: ListingDetail }) {
  const router = useRouter();
  const online = useOnline();
  const toast = useToast();
  const { update } = useSelling();
  const [form, setForm] = useState(() => formOf(listing));
  const [shown, setShown] = useState<readonly DetailsField[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const positions = useRef<Partial<Record<DetailsField, number>>>({});

  const missing = missingFields(form);
  const change = (patch: Partial<DetailsForm>) => {
    setForm((current) => ({ ...current, ...patch }));
  };
  const errorOf = (field: DetailsField) =>
    shown.includes(field) && missing.includes(field) ? FIELD_ERRORS[field] : null;

  /** The switched-off button leads to what is missing (design.md P2). */
  const showMissing = () => {
    setShown(missing);
    const first = missing[0];
    if (first) scroll.current?.scrollTo({ y: positions.current[first] ?? 0, animated: true });
  };

  async function save() {
    setNotice(null);
    setSaving(true);
    try {
      const patch = detailsPatch(listing, form);
      if (patch) await update(listing, patch);
      router.push({ pathname: '/sell/photos', params: { listingId: listing.id } });
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setSaving(false);
    }
  }

  /** Closing keeps what is already filled in; a failure is only announced. */
  const saveOnClose = () => {
    const patch = detailsPatch(listing, form);
    if (!patch) return;
    update(listing, patch).catch((error: unknown) => {
      toast(errorNotice(error).text);
    });
  };

  const field = (name: DetailsField, content: ReactNode) => (
    <View
      style={{ gap: spacing[2] }}
      onLayout={({ nativeEvent }) => {
        positions.current[name] = nativeEvent.layout.y;
      }}
    >
      {content}
    </View>
  );
  const hint = sizeHint(listing, sizeOf(form));
  const sizeError = errorOf('size');
  const conditionError = errorOf('condition');

  return (
    <WizardScreen
      step={2}
      testID="sell-details"
      scrollRef={scroll}
      onClose={saveOnClose}
      footer={
        <BottomBar
          primary={
            <Button
              testID="details-continue"
              label="Pokračovat"
              disabled={!online || missing.length > 0}
              loading={saving}
              onPress={() => void save()}
              {...(online ? { onPressDisabled: showMissing } : {})}
            />
          }
        >
          {online ? null : (
            <Text variant="footnote" tone="secondary" align="center">
              {OFFLINE_HINT}
            </Text>
          )}
        </BottomBar>
      }
    >
      <ModelCard
        product={listing.product}
        onChange={() => {
          saveOnClose();
          router.push({ pathname: '/sell/model', params: { listingId: listing.id } });
        }}
      />
      {field(
        'size',
        <>
          <Text variant="subhead">Velikost (EU)</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}>
            {GRID_SIZES.map((size) => (
              <SizeChip
                key={size}
                system="EU"
                size={size}
                selected={form.otherSize === null && form.sizeEu === size}
                onPress={() => {
                  change({ sizeEu: size, otherSize: null });
                }}
              />
            ))}
          </View>
          <View style={{ alignSelf: 'flex-start' }}>
            <FilterChip
              testID="other-size"
              label="Jiná velikost"
              selected={form.otherSize !== null}
              onPress={() => {
                change({ otherSize: form.otherSize === null ? '' : null });
              }}
            />
          </View>
          {form.otherSize === null ? null : (
            <Input
              testID="other-size-input"
              label="Jiná velikost EU"
              value={form.otherSize}
              onChangeText={(otherSize) => {
                change({ otherSize });
              }}
              keyboardType="decimal-pad"
              maxLength={4}
              helper={`Od ${SIZE_EU_MIN} do ${SIZE_EU_MAX}, po půl čísle.`}
            />
          )}
          {hint ? (
            <Text variant="footnote" tone="secondary" testID="size-hint">
              {hint}
            </Text>
          ) : null}
          {sizeError ? <ErrorText text={sizeError} /> : null}
        </>,
      )}
      {field(
        'condition',
        <>
          <Text variant="subhead">Stav</Text>
          <SegmentedControl
            label="Stav"
            options={CONDITIONS}
            value={form.condition}
            onChange={(condition) => {
              change({ condition });
            }}
          />
          {conditionError ? <ErrorText text={conditionError} /> : null}
        </>,
      )}
      {field(
        'price',
        <>
          <Input
            testID="price"
            label="Cena"
            suffix="Kč"
            keyboardType="number-pad"
            value={groupedPrice(form.price)}
            onChangeText={(text) => {
              change({ price: priceDigits(text) });
            }}
            onBlur={() => {
              if (form.price !== '') setShown((current) => [...current, 'price']);
            }}
            error={errorOf('price')}
          />
          <PriceHint priceCzk={priceOf(form)} />
        </>,
      )}
      <Input
        testID="description"
        label="Popis (nepovinné)"
        value={form.description}
        onChangeText={(description) => {
          change({ description });
        }}
        multiline
        maxLength={LISTING_DESCRIPTION_MAX}
        placeholder="Např. nošené dvakrát, bez vad, původní tkaničky."
        helper={`${form.description.length}/${LISTING_DESCRIPTION_MAX}`}
      />
      {notice ? <Banner tone="danger" {...notice} testID="details-error" /> : null}
    </WizardScreen>
  );
}
