import { Tabs } from 'expo-router/js-tabs';
import { TabBar } from '../../src/navigation/TabBar';
import { TABS } from '../../src/navigation/tabs';

/**
 * Katalog · Prodat · Zprávy · Košík · Účet (D2-12, design.md § 3.1–3.2).
 * Badge counts arrive with `GET /me/badges` (M7.4) and the cart (M5.1).
 */
export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{ headerShown: false }}
      tabBar={({ state, navigateToTab, insets }) => (
        <TabBar state={state} navigateToTab={navigateToTab} insets={insets} />
      )}
    >
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.label }} />
      ))}
    </Tabs>
  );
}
