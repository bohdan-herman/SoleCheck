import { useLocalSearchParams } from 'expo-router';
import { RejectSheet } from '../../../../src/features/admin/RejectSheet';

/** The reason of a rejection, over AD2. */
export default function RejectRoute() {
  const { aiCheckId } = useLocalSearchParams<{ aiCheckId: string }>();
  return <RejectSheet aiCheckId={aiCheckId} />;
}
