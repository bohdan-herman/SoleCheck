import { Stack } from 'expo-router';
import { AdminGate } from '../../src/features/admin/AdminGate';
import { useColors } from '../../src/ui/theme';

/** The administration stack, entered from U1 (design.md § 3.1). */
export default function AdminLayout() {
  const colors = useColors();
  const sheet = {
    presentation: 'formSheet' as const,
    sheetAllowedDetents: [0.7, 1],
    sheetGrabberVisible: true,
    contentStyle: { backgroundColor: colors.bg.raised },
  };
  return (
    <AdminGate>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg.canvas } }}>
        <Stack.Screen name="reviews/[aiCheckId]/reject" options={sheet} />
        <Stack.Screen name="orders/[orderId]/status" options={sheet} />
        <Stack.Screen name="orders/[orderId]/cancel" options={sheet} />
        <Stack.Screen name="payouts/[payoutId]/paid" options={sheet} />
        <Stack.Screen name="payouts/[payoutId]/reject" options={sheet} />
      </Stack>
    </AdminGate>
  );
}
