import { useLocalSearchParams } from 'expo-router';
import { PaidSheet } from '../../../../src/features/admin/PayoutSheets';

/** «Reference platby» of AD9a. */
export default function PaidRoute() {
  const { payoutId } = useLocalSearchParams<{ payoutId: string }>();
  return <PaidSheet payoutId={payoutId} />;
}
