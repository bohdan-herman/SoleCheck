import { layout, spacing } from '@solecheck/design/tokens';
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
      <View style={{ padding: layout.gutter, gap: spacing[2] }}>
        <ListRow
          testID="admin-reviews"
          label="Ruční kontrola"
          onPress={() => {
            router.push('/admin/reviews');
          }}
        />
        <ListRow
          testID="admin-reports"
          label="Nahlášené zprávy"
          onPress={() => {
            router.push('/admin/reports');
          }}
        />
        <ListRow
          testID="admin-payouts"
          label="Výplaty"
          onPress={() => {
            router.push('/admin/payouts');
          }}
        />
        <ListRow
          testID="admin-orders"
          label="Objednávky"
          onPress={() => {
            router.push('/admin/orders');
          }}
        />
        <ListRow
          testID="admin-users"
          label="Uživatelé"
          onPress={() => {
            router.push('/admin/users');
          }}
        />
        <ListRow
          testID="admin-products"
          label="Katalog modelů"
          onPress={() => {
            router.push('/admin/products');
          }}
        />
      </View>
    </TitledScreen>
  );
}
