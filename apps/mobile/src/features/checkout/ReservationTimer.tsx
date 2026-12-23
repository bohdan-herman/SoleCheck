import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { Banner } from '../../ui/Banner';

const TICK_MS = 1_000;
const TEXT = 'Páry máte rezervované ještě';
/** A screen reader hears only these two (design.md § 6.5). */
const SPOKEN: readonly { seconds: number; text: string }[] = [
  { seconds: 60, text: `${TEXT} 1 minutu.` },
  { seconds: 300, text: `${TEXT} 5 minut.` },
];

const secondsTo = (deadline: number) => Math.max(0, Math.ceil((deadline - Date.now()) / 1_000));

/** 1182 → «19:42». */
export function clock(seconds: number): string {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

type Props = {
  /** In the time of this device; the clock runs on also while the app is in the background. */
  deadline: number;
  /** While the sheet of Stripe is open or a request is on its way, the end has to wait for them. */
  isPaused: boolean;
  onEnd: () => void;
};

/** «Páry máte rezervované ještě 19:42» on K4. */
export function ReservationTimer({ deadline, isPaused, onEnd }: Props) {
  const [left, setLeft] = useState(() => secondsTo(deadline));
  const spoken = useRef(left);
  useEffect(() => {
    const timer = setInterval(() => {
      setLeft(secondsTo(deadline));
    }, TICK_MS);
    return () => {
      clearInterval(timer);
    };
  }, [deadline]);
  useEffect(() => {
    const passed = SPOKEN.find(({ seconds }) => spoken.current > seconds && left <= seconds);
    spoken.current = left;
    if (passed) AccessibilityInfo.announceForAccessibility(passed.text);
  }, [left]);
  const end = useEffectEvent(onEnd);
  const isOver = left === 0 && !isPaused;
  useEffect(() => {
    if (isOver) end();
  }, [isOver]);
  return <Banner testID="reservation" tone="info" text={TEXT} value={clock(left)} isAnnounced={false} />;
}
