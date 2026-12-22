import { light, radius } from '@solecheck/design/tokens';
import { useRef, useState } from 'react';
import { View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import { useColors } from './theme';
import { slopFor } from './touch';

const HANDLE = 28;
const TRACK = 4;

export type Scale = { min: number; max: number; step: number };

/** The allowed value nearest to a point on a track `width` long. */
export function valueAt(x: number, width: number, { min, max, step }: Scale): number {
  if (width <= 0) return min;
  const raw = min + (Math.min(Math.max(x, 0), width) / width) * (max - min);
  return Math.min(max, min + Math.round((raw - min) / step) * step);
}

type Thumb = {
  key: string;
  value: number;
  /** The range this handle may move in, e.g. up to the other one. */
  from: number;
  to: number;
  label: string;
  spoken: string;
  onChange: (value: number) => void;
};

type HandleProps = { thumb: Thumb; width: number; scale: Scale; accessibilityStep: number };

function Handle({ thumb, width, scale, accessibilityStep }: HandleProps) {
  const colors = useColors();
  const { value, from, to, onChange } = thumb;
  const x = scale.max === scale.min ? 0 : ((value - scale.min) / (scale.max - scale.min)) * width;
  const start = useRef(0);
  const set = (next: number) => {
    const allowed = Math.min(Math.max(next, from), to);
    if (allowed !== value) onChange(allowed);
  };
  const pan = usePanGesture({
    // The value lives in React state, so the callbacks belong to its thread.
    runOnJS: true,
    // A vertical move scrolls the sheet.
    activeOffsetX: [-4, 4],
    failOffsetY: [-12, 12],
    onActivate: () => {
      start.current = x;
    },
    onUpdate: ({ translationX }) => {
      set(valueAt(start.current + translationX, width, scale));
    },
  });
  return (
    <GestureDetector gesture={pan}>
      <View
        testID={`slider-${thumb.key}`}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel={thumb.label}
        accessibilityValue={{ text: thumb.spoken }}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={({ nativeEvent }) => {
          set(value + (nativeEvent.actionName === 'increment' ? accessibilityStep : -accessibilityStep));
        }}
        hitSlop={slopFor(HANDLE)}
        style={{
          position: 'absolute',
          left: x,
          width: HANDLE,
          height: HANDLE,
          borderRadius: radius.full,
          // Handles are white in both themes, like the platforms' own sliders.
          backgroundColor: light.bg.raised,
          borderWidth: 1,
          borderColor: colors.border.strong,
          // Both handles at the right end: the lower one must stay reachable.
          zIndex: value > (scale.min + scale.max) / 2 && thumb.to < scale.max ? 1 : 0,
        }}
      />
    </GestureDetector>
  );
}

type TrackProps = {
  thumbs: Thumb[];
  fill: [from: number, to: number];
  scale: Scale;
  accessibilityStep: number;
};

function Track({ thumbs, fill, scale, accessibilityStep }: TrackProps) {
  const colors = useColors();
  const [width, setWidth] = useState(0);
  // Handles stay inside the track's box, so their centres travel a handle less.
  const travel = Math.max(width - HANDLE, 0);
  const at = (value: number) => ((value - scale.min) / (scale.max - scale.min)) * travel + HANDLE / 2;
  return (
    <View
      onLayout={({ nativeEvent }) => {
        setWidth(nativeEvent.layout.width);
      }}
      style={{ height: HANDLE, justifyContent: 'center' }}
    >
      <View style={{ height: TRACK, borderRadius: radius.full, backgroundColor: colors.border.default }} />
      <View
        style={{
          position: 'absolute',
          left: at(fill[0]),
          width: Math.max(at(fill[1]) - at(fill[0]), 0),
          height: TRACK,
          borderRadius: radius.full,
          backgroundColor: colors.text.primary,
        }}
      />
      {thumbs.map((thumb) => (
        <Handle
          key={thumb.key}
          thumb={thumb}
          width={travel}
          scale={scale}
          accessibilityStep={accessibilityStep}
        />
      ))}
    </View>
  );
}

type SliderProps = {
  value: number;
  scale: Scale;
  onChange: (value: number) => void;
  label: string;
  spoken: string;
  testKey: string;
};

/** design.md § 8.13 `Slider`: one value. */
export function Slider({ value, scale, onChange, label, spoken, testKey }: SliderProps) {
  return (
    <Track
      scale={scale}
      accessibilityStep={scale.step}
      fill={[scale.min, value]}
      thumbs={[{ key: testKey, value, from: scale.min, to: scale.max, label, spoken, onChange }]}
    />
  );
}

type RangeSliderProps = {
  low: number;
  high: number;
  scale: Scale;
  /** A bigger step for screen readers than the finger's. */
  accessibilityStep: number;
  onChange: (low: number, high: number) => void;
  labels: { low: string; high: string };
  spoken: (value: number) => string;
  testKey: string;
};

/** design.md § 8.13 `RangeSlider`: two handles that never cross. */
export function RangeSlider(props: RangeSliderProps) {
  const { low, high, scale, accessibilityStep, onChange, labels, spoken, testKey } = props;
  return (
    <Track
      scale={scale}
      accessibilityStep={accessibilityStep}
      fill={[low, high]}
      thumbs={[
        {
          key: `${testKey}-low`,
          value: low,
          from: scale.min,
          to: high,
          label: labels.low,
          spoken: spoken(low),
          onChange: (value) => {
            onChange(value, high);
          },
        },
        {
          key: `${testKey}-high`,
          value: high,
          from: low,
          to: scale.max,
          label: labels.high,
          spoken: spoken(high),
          onChange: (value) => {
            onChange(low, value);
          },
        },
      ]}
    />
  );
}
