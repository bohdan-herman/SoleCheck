import type { ListingDetail } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView } from 'react-native';
import { errorNotice, type Notice } from '../../api/error-notice';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Banner } from '../../ui/Banner';
import { Button } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { EyeOffIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { useListing } from '../listing-detail/useListing';
import { detailsPatch, FIELD_ERRORS, formOf, priceOf } from './draft';
import { DescriptionField, PriceField } from './fields';
import { useSelling } from './useSelling';

/** «Cena a popis» of a published listing: the only changes that need no new check (design.md C5). */
export function EditListingSheet({ listingId }: { listingId: string }) {
  const { query } = useListing(listingId);
  const listing = query.data;
  const content = () => {
    if (listing?.status === 'active') return <PriceAndDescription key={listing.id} listing={listing} />;
    if (listing) return <EmptyState icon={EyeOffIcon} title="Stav se mezitím změnil" />;
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    return (
      <Skeleton>
        <SkeletonBlock height={160} rounded="lg" />
      </Skeleton>
    );
  };
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        testID="edit-listing"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: layout.gutter, paddingTop: spacing[6], gap: spacing[4] }}
      >
        <Text variant="title2" accessibilityRole="header">
          Cena a popis
        </Text>
        {content()}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function PriceAndDescription({ listing }: { listing: ListingDetail }) {
  const router = useRouter();
  const online = useOnline();
  const toast = useToast();
  const { update } = useSelling();
  const [form, setForm] = useState(() => formOf(listing));
  const [notice, setNotice] = useState<Notice | null>(null);
  const [saving, setSaving] = useState(false);
  const valid = priceOf(form) !== null;

  async function save() {
    setNotice(null);
    setSaving(true);
    try {
      const patch = detailsPatch(listing, form);
      if (patch) {
        await update(listing, patch);
        toast('Změny jsou uložené.');
      }
      router.back();
    } catch (error) {
      setNotice(errorNotice(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <PriceField
        value={form.price}
        onChange={(price) => {
          setForm((current) => ({ ...current, price }));
        }}
        error={valid ? null : FIELD_ERRORS.price}
      />
      <DescriptionField
        value={form.description}
        onChange={(description) => {
          setForm((current) => ({ ...current, description }));
        }}
      />
      {notice ? <Banner tone="danger" {...notice} testID="edit-error" /> : null}
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
      <Button
        testID="edit-save"
        label="Uložit"
        disabled={!online || !valid}
        loading={saving}
        onPress={() => void save()}
      />
    </>
  );
}
