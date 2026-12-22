import { Stack } from 'expo-router';
import { useColors } from '../../src/ui/theme';

/** P1–P4: one stack over the tabs, a full-screen modal on iOS (design.md § 3.1). */
export default function SellLayout() {
  const colors = useColors();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg.canvas } }} />
  );
}
