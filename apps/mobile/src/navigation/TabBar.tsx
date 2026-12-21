import { layout, radius, spacing, typography } from '@solecheck/design/tokens';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Pressable, View } from 'react-native';
import { Text } from '../ui/Text';
import { useColors } from '../ui/theme';
import {
  badgeText,
  NO_BADGES,
  TABS,
  tabAccessibilityLabel,
  tabBadge,
  type BadgeSources,
  type TabName,
} from './tabs';

const BAR_HEIGHT = 56;
const INDICATOR = { width: 56, height: 32 };
const BADGE_MIN = 18;
const DOT = 8;

type Props = Pick<BottomTabBarProps, 'state' | 'navigateToTab' | 'insets'> & { badges?: BadgeSources };

function isTabName(name: string): name is TabName {
  return TABS.some((tab) => tab.name === name);
}

/**
 * Custom tab bar (design.md § 8.12): the same look on both platforms, a lime
 * pill behind the active icon, labels always visible, badges from § 3.2.
 */
export function TabBar({ state, navigateToTab, insets, badges = NO_BADGES }: Props) {
  const colors = useColors();
  return (
    <View
      accessibilityRole="tablist"
      style={{
        flexDirection: 'row',
        backgroundColor: colors.tabbar.bg,
        borderTopWidth: 1,
        borderTopColor: colors.tabbar.border,
        paddingBottom: insets.bottom,
      }}
    >
      {state.routes.map((route, index) => {
        const tab = TABS.find((t) => t.name === route.name);
        if (!tab || !isTabName(route.name)) return null;
        const focused = state.index === index;
        const badge = tabBadge(tab.name, badges);
        const text = badgeText(badge);
        const Icon = tab.icon;
        return (
          <Pressable
            key={route.key}
            testID={`tab-${tab.name}`}
            accessibilityRole="tab"
            accessibilityState={{ selected: focused }}
            accessibilityLabel={tabAccessibilityLabel(tab.label, tab.name, badge)}
            onPress={() => {
              if (!focused) navigateToTab(route.key);
            }}
            style={{
              flex: 1,
              height: BAR_HEIGHT,
              alignItems: 'center',
              justifyContent: 'center',
              gap: spacing[0.5],
            }}
          >
            <View
              style={{
                ...INDICATOR,
                borderRadius: radius.full,
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: focused ? colors.tabbar.indicator : 'transparent',
              }}
            >
              <Icon
                size={layout.iconSize.lg}
                strokeWidth={layout.iconStroke}
                color={focused ? colors.tabbar.iconActive : colors.tabbar.icon}
              />
              {badge?.kind === 'dot' && (
                <View
                  testID={`tab-${tab.name}-dot`}
                  style={{
                    position: 'absolute',
                    top: spacing[1],
                    right: spacing[3],
                    width: DOT,
                    height: DOT,
                    borderRadius: radius.full,
                    backgroundColor: colors.tabbar.badge,
                  }}
                />
              )}
              {text !== null && (
                <View
                  testID={`tab-${tab.name}-badge`}
                  style={{
                    position: 'absolute',
                    top: 0,
                    right: spacing[1],
                    minWidth: BADGE_MIN,
                    height: BADGE_MIN,
                    paddingHorizontal: spacing[1],
                    borderRadius: radius.full,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: colors.tabbar.badge,
                  }}
                >
                  <Text variant="badge" color={colors.tabbar.onBadge}>
                    {text}
                  </Text>
                </View>
              )}
            </View>
            <Text
              variant="tabLabel"
              tone={focused ? 'primary' : 'secondary'}
              maxFontSizeMultiplier={typography.tabLabel.maxScale}
            >
              {tab.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}
