import type { ListingDetail } from '@solecheck/contracts';
import { useRouter } from 'expo-router';
import { useAuthGate } from '../../auth/gate';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { useActionMenu } from '../../ui/ActionMenu';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';
import { nextStep, type WizardStep } from '../sell/draft';
import { statusText } from '../sell/status';
import { useListingActions } from '../sell/useListingActions';

const RESERVED_HINT = 'Někdo tento pár právě kupuje. Pokud platbu nedokončí, za několik minut se uvolní.';

/** The buttons lead nowhere yet: they say so and change nothing. */
function useComingSoon(): () => void {
  const toast = useToast();
  return () => {
    toast('Připravujeme.');
  };
}

function useOpenWizard() {
  const router = useRouter();
  return (step: WizardStep, listingId: string) => {
    router.push({ pathname: `/sell/${step}`, params: { listingId } });
  };
}

function OfflineHint() {
  return useOnline() ? null : (
    <Text variant="footnote" tone="secondary" align="center">
      {OFFLINE_HINT}
    </Text>
  );
}

function ActiveActions({ listing }: { listing: ListingDetail }) {
  const router = useRouter();
  const online = useOnline();
  const { menu, openMenu } = useActionMenu();
  const { busy, confirmEditPhotos, confirmWithdraw } = useListingActions(useOpenWizard());
  const { id } = listing;
  const edit = () => {
    openMenu({
      title: 'Upravit inzerát',
      items: [
        {
          label: 'Cena a popis',
          onPress: () => {
            router.push({ pathname: '/listing/[id]/edit', params: { id } });
          },
        },
        {
          label: 'Fotky',
          onPress: () => {
            confirmEditPhotos(id);
          },
        },
      ],
    });
  };
  return (
    <BottomBar
      testID="owner-bar"
      secondary={
        <Button
          testID="cta-edit"
          label="Upravit"
          variant="secondary"
          onPress={edit}
          disabled={!online || busy}
        />
      }
      primary={
        <Button
          testID="cta-withdraw"
          label="Stáhnout z prodeje"
          variant="secondary"
          loading={busy}
          disabled={!online}
          onPress={() => {
            confirmWithdraw(id);
          }}
        />
      }
    >
      <OfflineHint />
      {menu}
    </BottomBar>
  );
}

function WithdrawnActions({ listing }: { listing: ListingDetail }) {
  const router = useRouter();
  const online = useOnline();
  const { busy, reopen, confirmRemoval } = useListingActions(useOpenWizard());
  return (
    <BottomBar
      testID="owner-bar"
      secondary={
        <Button
          testID="cta-delete"
          label="Smazat"
          variant="secondary"
          disabled={!online || busy}
          onPress={() => {
            confirmRemoval(listing, () => {
              if (router.canGoBack()) router.back();
              else router.dismissTo('/');
            });
          }}
        />
      }
      primary={
        <Button
          testID="cta-reopen"
          label="Upravit a vrátit do prodeje"
          loading={busy}
          disabled={!online}
          onPress={() => void reopen(listing.id, 'summary')}
        />
      }
    >
      <OfflineHint />
    </BottomBar>
  );
}

function OwnerActions({ listing }: { listing: ListingDetail }) {
  const router = useRouter();
  const openWizard = useOpenWizard();
  switch (listing.status) {
    case 'active':
      return <ActiveActions listing={listing} />;
    case 'withdrawn':
      return <WithdrawnActions listing={listing} />;
    case 'draft':
      return (
        <StatusBar
          listing={listing}
          action={{
            label: 'Pokračovat',
            onPress: () => {
              openWizard(nextStep(listing, listing.photos.length), listing.id);
            },
          }}
        />
      );
    default:
      return (
        <StatusBar
          listing={listing}
          action={{
            label: 'Výsledek kontroly',
            onPress: () => {
              router.push({ pathname: '/sell/result/[listingId]', params: { listingId: listing.id } });
            },
          }}
        />
      );
  }
}

function StatusBar({
  listing,
  action,
}: {
  listing: ListingDetail;
  action?: { label: string; onPress: () => void };
}) {
  const { status, latestAiCheck } = listing;
  return (
    <BottomBar
      testID="status-bar"
      primary={action ? <Button testID="cta-status" size="md" variant="secondary" {...action} /> : undefined}
    >
      <Text variant="bodyStrong" align="center">
        {`Stav: ${statusText({ status, aiCheckStatus: latestAiCheck?.status ?? null })}`}
      </Text>
    </BottomBar>
  );
}

function BuyerActions({ listing }: { listing: ListingDetail }) {
  const online = useOnline();
  const comingSoon = useComingSoon();
  const requireVerifiedUser = useAuthGate();
  const hint = online ? (listing.isReserved ? RESERVED_HINT : null) : OFFLINE_HINT;
  return (
    <BottomBar
      testID="buyer-bar"
      secondary={
        <Button
          testID="cta-chat"
          label="Napsat prodejci"
          variant="secondary"
          disabled={!online}
          onPress={() => {
            // TODO(M4): open the conversation, also as the place to go after the gate.
            if (requireVerifiedUser('chat', `/listing/${listing.id}`)) comingSoon();
          }}
        />
      }
      primary={
        <Button
          testID="cta-cart"
          label="Přidat do košíku"
          disabled={!online || listing.isReserved}
          // TODO(M5): the cart is on the device and open to guests, so there is no gate (design.md § 3.3).
          onPress={comingSoon}
        />
      }
    >
      {hint ? (
        <Text variant="footnote" tone="secondary" align="center">
          {hint}
        </Text>
      ) : null}
    </BottomBar>
  );
}

/** The sticky bar of C5: what this visitor can do with this listing. A sold pair has none. */
export function DetailActions({ listing }: { listing: ListingDetail }) {
  if (listing.status === 'sold') return null;
  if (listing.isOwn) return <OwnerActions listing={listing} />;
  // Only an admin can see somebody's listing outside the catalogue.
  if (listing.status !== 'active') return <StatusBar listing={listing} />;
  return <BuyerActions listing={listing} />;
}
