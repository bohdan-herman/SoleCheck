import type { AiCheck, ListingDetail, PhotoAngle } from '@solecheck/contracts';
import { layout, spacing } from '@solecheck/design/tokens';
import * as Haptics from 'expo-haptics';
import { Redirect, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { Button } from '../../ui/Button';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { FormScreen } from '../../ui/FormScreen';
import {
  CircleCheckIcon,
  ClockIcon,
  EyeOffIcon,
  ShieldXIcon,
  UserRoundSearchIcon,
  WifiOffIcon,
} from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { Text } from '../../ui/Text';
import { TextButton } from '../../ui/TextButton';
import { useColors } from '../../ui/theme';
import { AiCard, ManualCheckCard, VerdictBadge } from '../listing-detail/AiCard';
import { useListingActions } from '../sell/useListingActions';
import { AngleChecks } from './AngleChecks';
import { PhotoScan } from './PhotoScan';
import { useCheckResult } from './useCheckResult';

/** U4: where the seller's listings are. */
const HOME = '/account/listings';

type Actions = ReturnType<typeof useListingActions>;

function Step({ label, state }: { label: string; state: 'done' | 'now' | 'next' }) {
  const colors = useColors();
  const Icon = state === 'done' ? CircleCheckIcon : ClockIcon;
  const word = { done: 'hotovo', now: 'probíhá', next: 'čeká' }[state];
  return (
    <View
      accessible
      accessibilityLabel={`${label}, ${word}`}
      style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[2] }}
    >
      {state === 'now' ? (
        <ActivityIndicator size={layout.iconSize.md} color={colors.text.primary} />
      ) : (
        <Icon
          size={layout.iconSize.md}
          strokeWidth={layout.iconStroke}
          color={state === 'done' ? colors.success.text : colors.text.tertiary}
        />
      )}
      <Text variant="callout" tone={state === 'next' ? 'secondary' : 'primary'}>
        {label}
      </Text>
    </View>
  );
}

function Waiting({ listing, check, actions }: { listing: ListingDetail; check: AiCheck; actions: Actions }) {
  const online = useOnline();
  const queued = check.status === 'queued';
  const delayed = check.attempts > 1;
  return (
    <View testID="result-waiting" style={{ gap: spacing[6] }}>
      <PhotoScan photos={listing.photos} />
      <View style={{ gap: spacing[2] }} accessibilityLiveRegion="polite">
        <Text variant="title2" accessibilityRole="header">
          Kontrolujeme vaše fotky
        </Text>
        <Text variant="callout" tone="secondary">
          {delayed
            ? 'Kontrola se zdržela, zkusíme to znovu automaticky.'
            : 'Obvykle to trvá do minuty. Můžete aplikaci zavřít, dáme vám vědět.'}
        </Text>
      </View>
      <View style={{ gap: spacing[3] }}>
        <Step label="Fotky nahrány" state="done" />
        <Step label={queued ? 'Čeká ve frontě' : 'AI analyzuje pravost a stav'} state="now" />
        <Step label="Výsledek" state="next" />
      </View>
      {queued ? (
        <TextButton
          testID="unsubmit"
          label="Zrušit odeslání"
          disabled={!online || actions.busy}
          onPress={() => {
            actions.confirmUnsubmit(listing.id);
          }}
        />
      ) : null}
    </View>
  );
}

function Published({ listing, check }: { listing: ListingDetail; check: AiCheck }) {
  const router = useRouter();
  const { aiCard, photos } = listing;
  useEffect(() => {
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
  }, []);
  const openAngle = (angle: PhotoAngle) => {
    const photo = photos.findIndex((item) => item.angle === angle);
    if (photo >= 0) router.push({ pathname: '/listing/[id]/photos', params: { id: listing.id, photo } });
  };
  return (
    <View testID="result-published" style={{ gap: spacing[6] }}>
      <View style={{ gap: spacing[2] }} accessibilityLiveRegion="polite">
        {aiCard ? <VerdictBadge card={aiCard} /> : null}
        <Text variant="title1" accessibilityRole="header">
          Inzerát je zveřejněn
        </Text>
      </View>
      {aiCard ? (
        <AiCard card={aiCard} onOpenAngle={openAngle}>
          <AngleChecks photos={photos} checks={check.angleChecks} onOpenAngle={openAngle} />
        </AiCard>
      ) : (
        <ManualCheckCard />
      )}
      <Button
        testID="show-listing"
        label="Zobrazit inzerát"
        onPress={() => {
          router.replace({ pathname: '/listing/[id]', params: { id: listing.id } });
        }}
      />
      <TextButton
        testID="sell-another"
        label="Prodat další pár"
        onPress={() => {
          router.replace('/sell/model');
        }}
      />
    </View>
  );
}

/** Neither a number nor a reason, whatever it is that a person has to look at (D2-10). */
function InReview() {
  return (
    <EmptyState
      testID="result-review"
      icon={UserRoundSearchIcon}
      tone="warning"
      title="Čeká na ruční kontrolu"
      text="Inzerát zkontroluje člověk z týmu SoleCheck. Dáme vám vědět."
    />
  );
}

function Rejected({ listing, check, actions }: { listing: ListingDetail; check: AiCheck; actions: Actions }) {
  const router = useRouter();
  const online = useOnline();
  const off = !online || actions.busy;
  return (
    <View testID="result-rejected" style={{ gap: spacing[4] }}>
      <EmptyState
        icon={ShieldXIcon}
        tone="danger"
        title="Inzerát neprošel kontrolou"
        text={check.reviewNote === null ? undefined : `Důvod: ${check.reviewNote}`}
      />
      <Text variant="footnote" tone="secondary" align="center">
        Co zkusit: ostřejší fotky, čitelný štítek, celá bota v záběru.
      </Text>
      <Button
        testID="retry-listing"
        label="Upravit a zkusit znovu"
        disabled={off}
        onPress={() => void actions.reopen(listing.id, 'photos')}
      />
      <Button
        testID="delete-listing"
        label="Smazat inzerát"
        variant="danger"
        disabled={off}
        onPress={() => {
          actions.confirmRemoval(listing, () => {
            router.dismissTo(HOME);
          });
        }}
      />
    </View>
  );
}

function Loading() {
  return (
    <Skeleton testID="result-loading">
      <View style={{ gap: spacing[4] }}>
        <SkeletonBlock height={220} rounded="lg" />
        <SkeletonBlock width="70%" height={spacing[6]} />
        <SkeletonBlock width="90%" height={spacing[5]} />
      </View>
    </Skeleton>
  );
}

type ResultProps = {
  listing: ListingDetail;
  actions: Actions;
  /** The wizard is about to replace this screen, and the listing is already its draft. */
  leaving: boolean;
};

function Result({ listing, actions, leaving }: ResultProps) {
  const check = listing.latestAiCheck;
  if (check && listing.status === 'checking') {
    return check.status === 'queued' || check.status === 'running' ? (
      <Waiting listing={listing} check={check} actions={actions} />
    ) : (
      <InReview />
    );
  }
  if (check && listing.status === 'active') return <Published listing={listing} check={check} />;
  if (check && listing.status === 'rejected') {
    return <Rejected listing={listing} check={check} actions={actions} />;
  }
  // Taken back or withdrawn elsewhere: there is no result to wait for.
  return actions.busy || leaving ? <Loading /> : <Redirect href={HOME} />;
}

/** P5 Výsledek kontroly (design.md § 6.3). */
export function ResultScreen({ listingId }: { listingId: string }) {
  const router = useRouter();
  const online = useOnline();
  const { query, unavailable } = useCheckResult(listingId);
  const [leaving, setLeaving] = useState(false);
  const actions = useListingActions((step, id) => {
    setLeaving(true);
    router.replace({ pathname: `/sell/${step}`, params: { listingId: id } });
  });
  const close = () => {
    router.dismissTo(HOME);
  };
  const content = () => {
    if (unavailable) {
      return (
        <EmptyState
          testID="result-unavailable"
          icon={EyeOffIcon}
          title="Inzerát není dostupný"
          action={{ label: 'Moje inzeráty', onPress: close }}
        />
      );
    }
    if (query.data) return <Result listing={query.data} actions={actions} leaving={leaving} />;
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return <Loading />;
  };
  return (
    <FormScreen testID="sell-result" action={{ label: 'Hotovo', onPress: close, testID: 'result-done' }}>
      <Text variant="subhead" tone="secondary">
        Výsledek AI kontroly
      </Text>
      {content()}
    </FormScreen>
  );
}
