import type { ListingDetail } from '@solecheck/contracts';
import { useAuthGate } from '../../auth/gate';
import { STATUS_LABELS } from '../../labels/catalog';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { BottomBar } from '../../ui/BottomBar';
import { Button } from '../../ui/Button';
import { Text } from '../../ui/Text';
import { useToast } from '../../ui/Toast';

const RESERVED_HINT = 'Někdo tento pár právě kupuje. Pokud platbu nedokončí, za několik minut se uvolní.';

/** The buttons lead nowhere yet: they say so and change nothing. */
function useComingSoon(): () => void {
  const toast = useToast();
  return () => {
    toast('Připravujeme.');
  };
}

function statusLabel({ status, latestAiCheck }: ListingDetail): string {
  if (status === 'checking' && latestAiCheck?.status === 'needs_review') return 'Čeká na ruční kontrolu';
  return STATUS_LABELS[status];
}

function OwnerActions({ listing }: { listing: ListingDetail }) {
  const online = useOnline();
  const comingSoon = useComingSoon();
  const offlineHint = online ? null : (
    <Text variant="footnote" tone="secondary" align="center">
      {OFFLINE_HINT}
    </Text>
  );
  if (listing.status === 'active') {
    return (
      <BottomBar
        testID="owner-bar"
        // TODO(M3): price and description, photos (M3.4) and withdrawal of the listing.
        secondary={
          <Button
            testID="cta-edit"
            label="Upravit"
            variant="secondary"
            onPress={comingSoon}
            disabled={!online}
          />
        }
        primary={
          <Button
            testID="cta-withdraw"
            label="Stáhnout z prodeje"
            variant="secondary"
            onPress={comingSoon}
            disabled={!online}
          />
        }
      >
        {offlineHint}
      </BottomBar>
    );
  }
  if (listing.status === 'withdrawn') {
    return (
      <BottomBar
        testID="owner-bar"
        // TODO(M3): reopen the listing with all its data, or delete it.
        secondary={
          <Button
            testID="cta-delete"
            label="Smazat"
            variant="secondary"
            onPress={comingSoon}
            disabled={!online}
          />
        }
        primary={
          <Button
            testID="cta-reopen"
            label="Upravit a vrátit do prodeje"
            onPress={comingSoon}
            disabled={!online}
          />
        }
      >
        {offlineHint}
      </BottomBar>
    );
  }
  return <StatusBar listing={listing} />;
}

/** TODO(M3): a button to the result of the check (P5) or to the seller's listings (U4). */
function StatusBar({ listing }: { listing: ListingDetail }) {
  return (
    <BottomBar testID="status-bar">
      <Text variant="bodyStrong" align="center">
        {`Stav: ${statusLabel(listing)}`}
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
