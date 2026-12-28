import { useLocalSearchParams } from 'expo-router';
import { ProductScreen } from '../../../src/features/admin/ProductScreen';

/** AD8 Model; `new` for a new one. */
export default function ProductRoute() {
  const { productId } = useLocalSearchParams<{ productId: string }>();
  return <ProductScreen productId={productId} />;
}
