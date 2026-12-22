import { motion, radius } from '@solecheck/design/tokens';
import { useEffect, type ReactNode } from 'react';
import { View, type DimensionValue } from 'react-native';
import Animated, {
  interpolateColor,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { useColors } from './theme';

type BlockProps = {
  width?: DimensionValue;
  height?: number;
  aspectRatio?: number;
  rounded?: keyof typeof radius;
};

/** One grey block in the shape of what is loading; static under reduce motion (design.md § 8.11). */
export function SkeletonBlock({ width = '100%', height, aspectRatio, rounded = 'xs' }: BlockProps) {
  const colors = useColors();
  const still = useReducedMotion();
  const phase = useSharedValue(0);
  useEffect(() => {
    if (!still) phase.set(withRepeat(withTiming(1, { duration: motion.duration.shimmer / 2 }), -1, true));
  }, [phase, still]);
  const { skeleton, skeletonHighlight } = colors.bg;
  const shimmer = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(phase.get(), [0, 1], [skeleton, skeletonHighlight]),
  }));
  return (
    <Animated.View
      style={[
        {
          width,
          borderRadius: radius[rounded],
          ...(height === undefined ? {} : { height }),
          ...(aspectRatio === undefined ? {} : { aspectRatio }),
        },
        shimmer,
      ]}
    />
  );
}

/** Groups blocks into the single element a screen reader meets: «Načítání». */
export function Skeleton({ children, testID }: { children: ReactNode; testID?: string }) {
  return (
    <View testID={testID} accessible accessibilityLabel="Načítání" accessibilityState={{ busy: true }}>
      {children}
    </View>
  );
}
