import { radius, spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { CheckIcon, XIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

const DOT = 12;
const MARK = 8;
const LINE = 2;

export type TimelineStep = {
  label: string;
  /** Under the label, also spoken. */
  detail?: string | undefined;
  state: 'done' | 'current' | 'future' | 'cancelled';
  /** Something to act on, e.g. the number of the parcel to copy; not a part of the spoken step. */
  extra?: ReactNode;
};

const SPOKEN = { done: null, current: 'aktuální stav', future: 'zatím ne', cancelled: null } as const;

function Dot({ state }: Pick<TimelineStep, 'state'>) {
  const colors = useColors();
  const isPassed = state === 'done' || state === 'cancelled';
  const Mark = state === 'done' ? CheckIcon : XIcon;
  return (
    <View
      style={{
        width: DOT,
        height: DOT,
        borderRadius: radius.full,
        borderWidth: isPassed ? 0 : 1.5,
        borderColor: state === 'current' ? colors.text.primary : colors.border.strong,
        backgroundColor: isPassed
          ? colors.text.primary
          : state === 'current'
            ? colors.accent.solid
            : 'transparent',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {isPassed ? <Mark size={MARK} strokeWidth={4} color={colors.text.inverse} /> : null}
    </View>
  );
}

/** design.md § 8.8: what has happened to an order from the top, and what comes next. */
export function StatusTimeline({ steps, testID }: { steps: readonly TimelineStep[]; testID?: string }) {
  const colors = useColors();
  return (
    <View testID={testID}>
      {steps.map(({ label, detail, state, extra }, index) => (
        <View key={label} style={{ flexDirection: 'row', gap: spacing[3] }}>
          <View style={{ alignItems: 'center', paddingTop: spacing[1], gap: spacing[1] }}>
            <Dot state={state} />
            {index < steps.length - 1 ? (
              <View style={{ width: LINE, flex: 1, backgroundColor: colors.border.default }} />
            ) : null}
          </View>
          <View style={{ flex: 1, paddingBottom: index < steps.length - 1 ? spacing[4] : 0 }}>
            <View accessible accessibilityLabel={[label, detail, SPOKEN[state]].filter(Boolean).join(', ')}>
              <Text variant="bodyStrong" tone={state === 'future' ? 'secondary' : 'primary'}>
                {label}
              </Text>
              {detail === undefined ? null : (
                <Text variant="footnote" tone="secondary">
                  {detail}
                </Text>
              )}
            </View>
            {extra}
          </View>
        </View>
      ))}
    </View>
  );
}
