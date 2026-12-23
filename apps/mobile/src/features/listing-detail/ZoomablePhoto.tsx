import { dark, layout, motion } from '@solecheck/design/tokens';
import { Image } from 'expo-image';
import { useState } from 'react';
import { View, type AccessibilityActionEvent } from 'react-native';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { useMediaSource } from '../../auth/useMediaSource';
import { ImageOffIcon } from '../../ui/icons';
import { TextButton } from '../../ui/TextButton';
import { clampOffset, DOUBLE_TAP_SCALE, MAX_SCALE, offsetForTap } from './zoom';

/** A downward swipe this long, or this fast, closes the gallery. */
const DISMISS_DISTANCE = 120;
const DISMISS_VELOCITY = 800;
const TIMING = { duration: motion.duration.base };

type Props = {
  /** `thumbUrl` shows until the large one is here. */
  photo: { url: string; thumbUrl?: string };
  isPrivate: boolean;
  width: number;
  height: number;
  label: string;
  zoomed: boolean;
  onZoomChange: (zoomed: boolean) => void;
  onDismiss: () => void;
  /** To the photo beside it; absent when there is only one. */
  onStep?: (direction: 1 | -1) => void;
  testID: string;
};

/** A screen reader turns the pages with its own swipe up and down. */
function stepping(onStep: (direction: 1 | -1) => void) {
  return {
    accessibilityRole: 'adjustable',
    accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
    onAccessibilityAction: ({ nativeEvent }: AccessibilityActionEvent) => {
      onStep(nativeEvent.actionName === 'increment' ? 1 : -1);
    },
  } as const;
}

/** One photo of C6: pinch to 4×, double tap 1× ↔ 2,5×, a swipe down closes. */
export function ZoomablePhoto(props: Props) {
  const { photo, isPrivate, width, height, label, zoomed, onZoomChange, onDismiss, onStep, testID } = props;
  const still = useReducedMotion();
  const source = useMediaSource(photo.url, isPrivate);
  const placeholder = useMediaSource(photo.thumbUrl ?? '', isPrivate);
  const [failed, setFailed] = useState(false);
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const startScale = useSharedValue(1);
  const startX = useSharedValue(0);
  const startY = useSharedValue(0);
  const drag = useSharedValue(0);

  const pinch = usePinchGesture({
    onActivate: () => {
      startScale.set(scale.get());
    },
    onUpdate: (event) => {
      const next = Math.min(Math.max(startScale.get() * event.scale, 1), MAX_SCALE);
      scale.set(next);
      x.set(clampOffset(x.get(), width, next));
      y.set(clampOffset(y.get(), height, next));
    },
    onDeactivate: () => {
      scheduleOnRN(onZoomChange, scale.get() > 1);
    },
  });
  const move = usePanGesture({
    enabled: zoomed,
    onActivate: () => {
      startX.set(x.get());
      startY.set(y.get());
    },
    onUpdate: (event) => {
      x.set(clampOffset(startX.get() + event.translationX, width, scale.get()));
      y.set(clampOffset(startY.get() + event.translationY, height, scale.get()));
    },
  });
  const dismiss = usePanGesture({
    enabled: !zoomed,
    maxPointers: 1,
    // Only downwards: a sideways move turns the page.
    activeOffsetY: 12,
    failOffsetX: [-12, 12],
    onUpdate: (event) => {
      if (!still) drag.set(Math.max(event.translationY, 0));
    },
    onDeactivate: (event) => {
      if (event.translationY > DISMISS_DISTANCE || event.velocityY > DISMISS_VELOCITY)
        scheduleOnRN(onDismiss);
      else drag.set(withTiming(0, TIMING));
    },
  });
  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: (event) => {
      const next = scale.get() > 1 ? 1 : DOUBLE_TAP_SCALE;
      scale.set(withTiming(next, TIMING));
      x.set(withTiming(offsetForTap(event.x, width, next), TIMING));
      y.set(withTiming(offsetForTap(event.y, height, next), TIMING));
      scheduleOnRN(onZoomChange, next > 1);
    },
  });
  const gesture = useSimultaneousGestures(pinch, move, dismiss, doubleTap);

  const style = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(drag.get() / height, 0.5),
    transform: [{ translateX: x.get() }, { translateY: y.get() + drag.get() }, { scale: scale.get() }],
  }));

  if (failed) {
    return (
      <View style={{ width, height, alignItems: 'center', justifyContent: 'center' }}>
        <ImageOffIcon size={layout.iconSize.xl} strokeWidth={layout.iconStroke} color={dark.text.secondary} />
        <TextButton
          testID={`${testID}-retry`}
          label="Zkusit znovu"
          color={dark.text.primary}
          onPress={() => {
            setFailed(false);
          }}
        />
      </View>
    );
  }
  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        testID={testID}
        accessible
        accessibilityLabel={label}
        {...(onStep ? stepping(onStep) : { accessibilityRole: 'image' })}
        style={[{ width, height }, style]}
      >
        <Image
          testID={`${testID}-image`}
          source={source}
          placeholder={photo.thumbUrl === undefined ? null : placeholder}
          cachePolicy={isPrivate ? 'memory' : 'disk'}
          placeholderContentFit="contain"
          contentFit="contain"
          onError={() => {
            setFailed(true);
          }}
          style={{ width, height }}
        />
      </Animated.View>
    </GestureDetector>
  );
}
