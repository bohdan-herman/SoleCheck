import { layout } from '@solecheck/design/tokens';
import { useRouter } from 'expo-router';
import { View } from 'react-native';
import { ListRow } from '../../ui/ListRow';
import { TitledScreen } from '../../ui/TitledScreen';

/**
 * AD0 Administrace (design.md § 6.7).
 * TODO(M7): tiles with the counts of `GET /me/badges`; the other queues come with their blocks.
 */
export function AdminHomeScreen() {
  const router = useRouter();
  return (
    <TitledScreen title="Administrace" testID="admin-home">
      <View style={{ padding: layout.gutter }}>
        <ListRow
          testID="admin-reviews"
          label="Ruční kontrola"
          onPress={() => {
            router.push('/admin/reviews');
          }}
        />
      </View>
    </TitledScreen>
  );
}
