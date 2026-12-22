import { Stack } from 'expo-router';
import { useColors } from '../../src/ui/theme';

/** A1–A5: one modal stack over the tabs (design.md § 3.1). */
export default function AuthLayout() {
  const colors = useColors();
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg.canvas } }} />
  );
}
