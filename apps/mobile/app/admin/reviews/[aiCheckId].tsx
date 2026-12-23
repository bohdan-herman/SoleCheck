import { useLocalSearchParams } from 'expo-router';
import { ReviewScreen } from '../../../src/features/admin/ReviewScreen';

/** AD2 Detail kontroly. */
export default function ReviewRoute() {
  const { aiCheckId } = useLocalSearchParams<{ aiCheckId: string }>();
  return <ReviewScreen aiCheckId={aiCheckId} />;
}
