import { useLocalSearchParams } from 'expo-router';
import { RejectPayoutSheet } from '../../../../src/features/admin/PayoutSheets';

/** «Důvod zamítnutí» of AD9a. */
export default function RejectPayoutRoute() {
  const { payoutId } = useLocalSearchParams<{ payoutId: string }>();
  return <RejectPayoutSheet payoutId={payoutId} />;
}
