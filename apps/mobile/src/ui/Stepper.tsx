import { radius, spacing } from '@solecheck/design/tokens';
import { View } from 'react-native';
import { useColors } from './theme';

const HEIGHT = 4;

type Props = { step: number; steps: readonly string[] };

/** design.md § 8.8: the steps of a flow, those reached filled; spoken as «Krok 2 ze 4: Detaily». */
export function Stepper({ step, steps }: Props) {
  const colors = useColors();
  return (
    <View
      accessible
      accessibilityLabel={`Krok ${step} ze ${steps.length}: ${steps[step - 1] ?? ''}`}
      style={{ flexDirection: 'row', gap: spacing[1] }}
    >
      {steps.map((name, index) => (
        <View
          key={name}
          style={{
            flex: 1,
            height: HEIGHT,
            borderRadius: radius.full,
            backgroundColor: index < step ? colors.text.primary : colors.border.default,
          }}
        />
      ))}
    </View>
  );
}
