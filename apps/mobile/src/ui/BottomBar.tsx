import { elevation, layout, spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useUiTheme } from './theme';

/** From this text size two buttons no longer fit side by side (design.md § 9). */
const STACK_FONT_SCALE = 1.6;

type Props = {
  secondary?: ReactNode;
  primary?: ReactNode;
  children?: ReactNode;
  /** In a tab: the tab bar under it already keeps clear of the screen's edge. */
  isAboveTabs?: boolean;
  testID?: string;
};

/** The sticky bar with the screen's actions: secondary 40 % on the left, primary 60 % (design.md § 8.1). */
export function BottomBar({ secondary, primary, children, isAboveTabs = false, testID }: Props) {
  const { colors, scheme } = useUiTheme();
  const insets = useSafeAreaInsets();
  const stacked = useWindowDimensions().fontScale >= STACK_FONT_SCALE;
  const single = !secondary || !primary;
  const share = (part: number) => (stacked || single ? { flexGrow: 1 } : { flex: part });
  return (
    <View
      testID={testID}
      style={{
        backgroundColor: colors.bg.raised,
        paddingHorizontal: layout.gutter,
        paddingTop: spacing[3],
        paddingBottom: isAboveTabs ? spacing[3] : Math.max(insets.bottom, spacing[3]),
        gap: spacing[2],
        ...elevation[scheme].level1,
      }}
    >
      {children}
      {secondary || primary ? (
        <View style={{ flexDirection: stacked ? 'column' : 'row', gap: spacing[2] }}>
          {secondary ? <View style={share(2)}>{secondary}</View> : null}
          {primary ? <View style={share(3)}>{primary}</View> : null}
        </View>
      ) : null}
    </View>
  );
}
