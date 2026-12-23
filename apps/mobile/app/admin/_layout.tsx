import { Stack } from 'expo-router';
import { AdminGate } from '../../src/features/admin/AdminGate';
import { useColors } from '../../src/ui/theme';

/** The administration stack, entered from U1 (design.md § 3.1). */
export default function AdminLayout() {
  const colors = useColors();
  return (
    <AdminGate>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg.canvas } }}>
        <Stack.Screen
          name="reviews/[aiCheckId]/reject"
          options={{
            presentation: 'formSheet',
            sheetAllowedDetents: [0.7, 1],
            sheetGrabberVisible: true,
            contentStyle: { backgroundColor: colors.bg.raised },
          }}
        />
      </Stack>
    </AdminGate>
  );
}
