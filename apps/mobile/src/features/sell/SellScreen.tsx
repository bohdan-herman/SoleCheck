import type { MyListingSummary } from '@solecheck/contracts';
import { layout, radius, spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { Alert, View } from 'react-native';
import { errorNotice } from '../../api/error-notice';
import { useRefreshErrorToast } from '../../api/useRefreshErrorToast';
import { useAuthGate } from '../../auth/gate';
import { useRefetchOnFocus } from '../../navigation/useRefetchOnFocus';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Button } from '../../ui/Button';
import { ErrorState } from '../../ui/EmptyState';
import { BadgeCheckIcon, CameraIcon, ScanSearchIcon, type LucideIcon } from '../../ui/icons';
import { OfflineBanner } from '../../ui/OfflineBanner';
import { Screen } from '../../ui/Screen';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { useToast } from '../../ui/Toast';
import { useListing } from '../listing-detail/useListing';
import { draftHint, nextStep } from './draft';
import { ListingRow } from './ListingRow';
import { statusText } from './status';
import { useMyListings, useSelling } from './useSelling';

const NEW_LISTING = '/sell/model';
const STEPS: readonly { icon: LucideIcon; label: string }[] = [
  { icon: CameraIcon, label: '6 fotek' },
  { icon: ScanSearchIcon, label: 'AI kontrola' },
  { icon: BadgeCheckIcon, label: 'Inzerát s AI kartou' },
];

function HowItWorks() {
  const colors = useColors();
  return (
    <View style={{ flexDirection: 'row', gap: spacing[2] }}>
      {STEPS.map(({ icon: Icon, label }) => (
        <View key={label} accessible style={{ flex: 1, alignItems: 'center', gap: spacing[2] }}>
          <View
            style={{
              padding: spacing[3],
              borderRadius: radius.full,
              backgroundColor: colors.bg.subtle,
            }}
          >
            <Icon size={layout.iconSize.lg} strokeWidth={layout.iconStroke} color={colors.text.primary} />
          </View>
          <Text variant="footnote" align="center">
            {label}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** A draft and what it lacks. The list does not count photos, so the row asks for its own detail. */
function DraftRow({ draft }: { draft: MyListingSummary }) {
  const router = useRouter();
  const toast = useToast();
  const { remove } = useSelling();
  const { query } = useListing(draft.id);
  const photoCount = query.data?.photos.length;
  const open = () => {
    const step = photoCount === undefined ? 'details' : nextStep(draft, photoCount);
    router.push({ pathname: `/sell/${step}`, params: { listingId: draft.id } });
  };
  const confirmRemoval = () => {
    Alert.alert('Smazat koncept?', 'Tuto akci nelze vrátit.', [
      { text: 'Zrušit', style: 'cancel' },
      {
        text: 'Smazat',
        style: 'destructive',
        onPress: () => {
          remove(draft.id).catch((error: unknown) => {
            toast(errorNotice(error).text);
          });
        },
      },
    ]);
  };
  return (
    <ListingRow
      listing={draft}
      detail={photoCount === undefined ? 'Koncept' : draftHint(draft, photoCount)}
      onPress={open}
      onMenu={confirmRemoval}
    />
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: spacing[3] }}>
      <Text variant="title3" accessibilityRole="header">
        {title}
      </Text>
      {children}
    </View>
  );
}

function Drafts() {
  const { query, listings } = useMyListings(['draft']);
  useRefetchOnFocus(query.refetch);
  useRefreshErrorToast(query);
  if (query.isPending) {
    return (
      <Skeleton testID="drafts-loading">
        <SkeletonBlock height={80} rounded="lg" />
      </Skeleton>
    );
  }
  if (query.isError && listings.length === 0) {
    return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
  }
  if (listings.length === 0) return null;
  return (
    <Section title="Rozpracované">
      {listings.map((draft) => (
        <DraftRow key={draft.id} draft={draft} />
      ))}
      {query.hasNextPage ? (
        <TextButton
          label="Zobrazit více"
          disabled={query.isFetchingNextPage}
          onPress={() => void query.fetchNextPage()}
        />
      ) : null}
    </Section>
  );
}

/** Being checked: by the AI or by a person, the seller cannot tell more. */
function BeingChecked() {
  const router = useRouter();
  const { query, listings } = useMyListings(['checking']);
  useRefetchOnFocus(query.refetch);
  if (listings.length === 0) return null;
  return (
    <Section title="Na kontrole">
      {listings.map((listing) => (
        <ListingRow
          key={listing.id}
          listing={listing}
          detail={statusText(listing)}
          onPress={() => {
            router.push({ pathname: '/listing/[id]', params: { id: listing.id } });
          }}
        />
      ))}
    </Section>
  );
}

/** P0 Prodat (design.md § 6.3). */
export function SellScreen() {
  const router = useRouter();
  const online = useOnline();
  const requireVerifiedUser = useAuthGate();
  return (
    <Screen testID="sell-screen">
      <OfflineBanner />
      <Text variant="title1" accessibilityRole="header">
        Prodat boty
      </Text>
      <Text variant="callout" tone="secondary">
        Nafoťte 6 fotek. AI odhadne pravost a stav a váš inzerát dostane AI kartu.
      </Text>
      <HowItWorks />
      <Button
        testID="new-listing"
        label="Nový inzerát"
        variant="accent"
        disabled={!online}
        onPress={() => {
          if (requireVerifiedUser('sell', NEW_LISTING)) router.push(NEW_LISTING);
        }}
      />
      {online ? null : (
        <Text variant="footnote" tone="secondary" align="center">
          {OFFLINE_HINT}
        </Text>
      )}
      <Drafts />
      <BeingChecked />
    </Screen>
  );
}
