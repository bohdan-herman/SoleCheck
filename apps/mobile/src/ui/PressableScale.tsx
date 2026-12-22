import { motion } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { Pressable, type PressableProps } from 'react-native';
import Animated, {
  ReduceMotion,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';

type Props = Omit<PressableProps, 'style' | 'children'> & { children: ReactNode };

/** A card that gives a little under the finger (design.md § 7.8); still under reduce motion. */
export function PressableScale({ children, ...props }: Props) {
  const still = useReducedMotion();
  const scale = useSharedValue(1);
  const style = useAnimatedStyle(() => ({ transform: [{ scale: scale.get() }] }));
  const to = (value: number) => {
    if (!still) scale.set(withSpring(value, { ...motion.spring.press, reduceMotion: ReduceMotion.System }));
  };
  return (
    <Pressable
      {...props}
      onPressIn={() => {
        to(motion.pressScale);
      }}
      onPressOut={() => {
        to(1);
      }}
    >
      <Animated.View style={style}>{children}</Animated.View>
    </Pressable>
  );
}
