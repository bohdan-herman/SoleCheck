import type { ListingDetail } from '@solecheck/contracts';
import { spacing } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { OFFLINE_HINT, useOnline } from '../../net/online';
import { EmptyState, ErrorState } from '../../ui/EmptyState';
import { EyeOffIcon, WifiOffIcon } from '../../ui/icons';
import { Skeleton, SkeletonBlock } from '../../ui/Skeleton';
import { useListing } from '../listing-detail/useListing';
import { WizardScreen } from './WizardScreen';

type Props = { listingId: string; step: 2 | 3 | 4; children: (listing: ListingDetail) => ReactNode };

/** P2–P4 work on a draft from the server, so they go on wherever it was left, also after a restart. */
export function DraftLoader({ listingId, step, children }: Props) {
  const router = useRouter();
  const online = useOnline();
  const { query, unavailable } = useListing(listingId);
  const listing = query.data;
  if (listing?.status === 'draft' && !unavailable) return children(listing);

  const close = {
    label: 'Zpět na Prodat',
    onPress: () => {
      router.dismissTo('/sell');
    },
  };
  const content = () => {
    if (unavailable)
      return <EmptyState icon={EyeOffIcon} title="Tato položka už neexistuje" action={close} />;
    if (listing) {
      return (
        <EmptyState
          testID="not-a-draft"
          icon={EyeOffIcon}
          title="Stav se mezitím změnil"
          text="Tento inzerát už není koncept, takže ho tady nelze upravit."
          action={close}
        />
      );
    }
    if (query.isError) return <ErrorState error={query.error} onRetry={() => void query.refetch()} />;
    if (!online) return <EmptyState icon={WifiOffIcon} title={OFFLINE_HINT} />;
    return (
      <Skeleton testID="draft-loading">
        <View style={{ gap: spacing[4] }}>
          <SkeletonBlock height={80} rounded="lg" />
          <SkeletonBlock height={200} rounded="lg" />
        </View>
      </Skeleton>
    );
  };
  return (
    <WizardScreen step={step} testID="wizard-draft">
      {content()}
    </WizardScreen>
  );
}
