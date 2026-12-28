import { useLocalSearchParams } from 'expo-router';
import { UserScreen } from '../../../src/features/admin/UserScreen';

/** AD6 Uživatel a role. */
export default function UserRoute() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  return <UserScreen userId={userId} />;
}
