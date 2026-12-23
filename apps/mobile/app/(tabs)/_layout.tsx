import { Tabs } from 'expo-router/js-tabs';
import { TabBar } from '../../src/navigation/TabBar';
import { badgeSources, TABS } from '../../src/navigation/tabs';
import { useBadges } from '../../src/features/chat/useChat';
import { useCartItems } from '../../src/state/cart';

/**
 * Katalog · Prodat · Zprávy · Košík · Účet (D2-12, design.md § 3.1–3.2).
 * Badge counts come from `GET /me/badges` and the WebSocket; the cart is on the device.
 */
export default function TabsLayout() {
  const badges = { ...badgeSources(useBadges()), cartItems: useCartItems()?.length ?? 0 };
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={({ state, navigateToTab, insets }) => (
        <TabBar state={state} navigateToTab={navigateToTab} insets={insets} badges={badges} />
      )}
    >
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.label }} />
      ))}
    </Tabs>
  );
}
