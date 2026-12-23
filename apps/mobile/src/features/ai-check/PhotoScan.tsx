import type { ListingPhoto } from '@solecheck/contracts';
import { radius, spacing } from '@solecheck/design/tokens';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from 'react-native-reanimated';
import { Photo } from '../../ui/Photo';
import { useColors } from '../../ui/theme';

const LINE = 3;
/** One way down; slow enough to stay calm (design.md § 9: no flashing). */
const SWEEP_MS = 2_400;

/** The seller's photos with a lime line passing over them; static under reduce motion. */
export function PhotoScan({ photos }: { photos: readonly ListingPhoto[] }) {
  const colors = useColors();
  const still = useReducedMotion();
  const [height, setHeight] = useState(0);
  const phase = useSharedValue(0);
  useEffect(() => {
    if (!still) {
      phase.set(
        withRepeat(withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad) }), -1, true),
      );
    }
  }, [phase, still]);
  const line = useAnimatedStyle(() => ({ transform: [{ translateY: phase.get() * (height - LINE) }] }));
  return (
    <View
      testID="photo-scan"
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
      onLayout={({ nativeEvent }) => {
        setHeight(nativeEvent.layout.height);
      }}
      style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing[2] }}
    >
      {photos.map((photo) => (
        <View key={photo.id} style={{ width: '30%', flexGrow: 1 }}>
          <Photo uri={photo.thumbUrl} aspectRatio={1} rounded="md" isPrivate />
        </View>
      ))}
      <Animated.View
        style={[
          {
            position: 'absolute',
            left: 0,
            right: 0,
            top: 0,
            height: LINE,
            borderRadius: radius.full,
            backgroundColor: colors.accent.solid,
          },
          line,
        ]}
      />
    </View>
  );
}
