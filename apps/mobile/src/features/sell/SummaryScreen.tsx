import type { ListingDetail } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { formatCzk, formatSize } from '@solecheck/domain';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { ApiError } from '../../api/client';
import { errorNotice, type Notice } from '../../api/error-notice';
import { useAuthGate } from '../../auth/gate';
import { ANGLE_LABELS, CONDITION_LABELS } from '../../labels/catalog';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { usePushPrompt } from '../../push/usePushPrompt';
import { Banner, type BannerTone } from '../../ui/Banner';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { Photo } from '../../ui/Photo';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import { DraftLoader } from './DraftLoader';
import { nextStep } from './draft';
import { PriceHint } from './fields';
import { useSelling } from './useSelling';
import { WizardScreen } from './WizardScreen';

function Block({
  title,
  editLabel,
  onEdit,
  testID,
  children,
}: {
  title: string;
  /** What «Upravit» is about, for a screen reader. */
  editLabel: string;
  onEdit: () => void;
  testID: string;
  children: ReactNode;
}) {
  const colors = useColors();
  return (
    <View
      style={{
        gap: spacing[2],
        padding: spacing[4],
        borderRadius: radius.lg,
        backgroundColor: colors.bg.raised,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <Text variant="subhead" tone="secondary" accessibilityRole="header">
          {title}
        </Text>
        <TextButton testID={testID} label="Upravit" spokenLabel={editLabel} onPress={onEdit} />
      </View>
      {children}
    </View>
  );
}

/** P4 Souhrn (design.md § 6.3). */
export function SummaryScreen({ listingId }: { listingId: string }) {
  return (
    <DraftLoader listingId={listingId} step={4}>
      {(listing) => <Summary listing={listing} />}
    </DraftLoader>
  );
}

function Details({ listing }: { listing: ListingDetail }) {
  const { sizeEu, condition, priceCzk, description } = listing;
  const facts = [
    sizeEu === null ? null : formatSize('EU', sizeEu),
    condition === null ? null : CONDITION_LABELS[condition],
  ].filter((fact) => fact !== null);
  return (
    <>
      <Text>{facts.join(' · ')}</Text>
      {priceCzk === null ? null : <Text variant="price">{formatCzk(priceCzk)}</Text>}
      <PriceHint priceCzk={priceCzk} />
      {description === null ? null : <Text variant="callout">{description}</Text>}
    </>
  );
}

function Summary({ listing }: { listing: ListingDetail }) {
  const router = useRouter();
  const online = useOnline();
  const toast = useToast();
  const requireVerifiedUser = useAuthGate();
  const { submit } = useSelling();
  const askAboutPush = usePushPrompt();
  const [notice, setNotice] = useState<(Notice & { tone: BannerTone }) | null>(null);
  const [sending, setSending] = useState(false);
  const params = { listingId: listing.id };
  const { product, photos } = listing;

  const goTo = (step: 'model' | 'details' | 'photos') => {
    const target = { pathname: `/sell/${step}`, params } as const;
    if (step === 'model') router.push(target);
    else router.dismissTo(target);
  };

  function showError(error: unknown) {
    const code = error instanceof ApiError ? error.code : null;
    if (code === 'email_not_verified') {
      router.push('/verify-required');
    } else if (code === 'photos_incomplete' || code === 'listing_incomplete') {
      toast(errorNotice(error).text);
      goTo(code === 'photos_incomplete' ? 'photos' : 'details');
    } else {
      setNotice({ ...errorNotice(error), tone: code === 'ai_daily_cap' ? 'warning' : 'danger' });
    }
  }

  async function send() {
    if (!requireVerifiedUser('sell', `/sell/summary?listingId=${listing.id}`)) return;
    setNotice(null);
    setSending(true);
    try {
      await submit(listing.id);
      // The steps before it belong to a draft that is no more: «back» from the result closes the wizard.
      router.dismissAll();
      router.replace({ pathname: '/sell/result/[listingId]', params });
      void askAboutPush('check');
    } catch (error) {
      showError(error);
    } finally {
      setSending(false);
    }
  }

  return (
    <WizardScreen
      step={4}
      testID="sell-summary"
      onBack={() => {
        goTo('photos');
      }}
      footer={
        <BottomBar
          primary={
            <Button
              testID="submit"
              label="Odeslat ke kontrole"
              variant="accent"
              disabled={!online || nextStep(listing, photos.length) !== 'summary'}
              loading={sending}
              onPress={() => void send()}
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
      <Block
        title="Fotky"
        editLabel="Upravit fotky"
        testID="edit-photos"
        onEdit={() => {
          goTo('photos');
        }}
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: layout.gridGap }}>
          {photos.map((photo) => (
            <Pressable
              key={photo.id}
              accessibilityRole="imagebutton"
              accessibilityLabel={`Fotka ${ANGLE_LABELS[photo.angle]}`}
              onPress={() => {
                goTo('photos');
              }}
              style={{ width: '30%', flexGrow: 1 }}
            >
              <Photo uri={photo.thumbUrl} aspectRatio={1} rounded="md" isPrivate />
            </Pressable>
          ))}
        </View>
      </Block>
      <Block
        title="Model"
        editLabel="Upravit model"
        testID="edit-model"
        onEdit={() => {
          goTo('model');
        }}
      >
        <Text variant="bodyStrong">{`${product.brand} ${product.model}`}</Text>
        <Text variant="footnote" tone="secondary">
          {`${product.colorway} · ${product.sku}`}
        </Text>
      </Block>
      <Block
        title="Detaily"
        editLabel="Upravit detaily"
        testID="edit-details"
        onEdit={() => {
          goTo('details');
        }}
      >
        <Details listing={listing} />
      </Block>
      <Banner tone="info" text="Po odeslání fotky zkontroluje AI. Během kontroly je nelze měnit." />
      {notice ? <Banner {...notice} testID="submit-error" /> : null}
    </WizardScreen>
  );
}
