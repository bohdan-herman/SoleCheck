import type { PhotoAngle } from '@solecheck/contracts';
import { layout } from '@solecheck/design/tokens';
import Svg, { Path } from 'react-native-svg';

const VIEW = { width: 64, height: 48 };

/** One-line drawings of what each photo should show (design.md § 8.7). */
const PATHS: Readonly<Record<PhotoAngle, string>> = {
  side: 'M6 36V18c4 3 9 3 13-1l5-5 14 13c5 4 12 4 18 6 2 1 2 3 2 5v2H6z M6 32h52',
  toe: 'M18 40c-3-10-2-24 14-28 16 4 17 18 14 28z M24 24h16 M23 30h18 M18 36h28',
  heel: 'M20 40c-2-10 1-20 3-28h18c2 8 5 18 3 28z M27 12v14h10V12 M19 36h26',
  sole: 'M24 44c-6 0-8-6-7-12 1-5 2-7 1-12-1-9 4-16 12-16s14 7 13 17c0 6-2 8-3 13-1 6-5 10-16 10z M21 16h20 M20 34h17',
  label: 'M14 8h36v32H14z M20 16h24 M20 22h16 M20 30h4 M28 30h2 M34 30h6 M20 35h24',
  box: 'M8 18h48v22H8z M6 10h52v8H6z M26 26h12',
};

type Props = { angle: PhotoAngle; width: number; color: string };

export function AngleGlyph({ angle, width, color }: Props) {
  return (
    <Svg
      width={width}
      height={(width * VIEW.height) / VIEW.width}
      viewBox={`0 0 ${VIEW.width} ${VIEW.height}`}
      accessible={false}
    >
      <Path
        d={PATHS[angle]}
        stroke={color}
        strokeWidth={layout.iconStroke}
        strokeLinejoin="round"
        strokeLinecap="round"
        fill="none"
      />
    </Svg>
  );
}
