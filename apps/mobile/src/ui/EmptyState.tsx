import { layout, radius, spacing } from '@solecheck/design/tokens';
import { View } from 'react-native';
import { errorNotice } from '../api/error-notice';
import { GENERIC_ERROR_CS } from '../api/client';
import { Button } from './Button';
import { CircleAlertIcon, type LucideIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

const CIRCLE = 64;

type Action = { label: string; onPress: () => void };
type Props = {
  icon: LucideIcon;
  title: string;
  text?: string | undefined;
  footnote?: string | undefined;
  /** The colour of the circle; the words say the same. */
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  action?: Action;
  testID?: string;
};

/** design.md § 8.11: centred icon in a circle, a title, up to two lines and at most one button. */
export function EmptyState({ icon: Icon, title, text, footnote, tone = 'neutral', action, testID }: Props) {
  const colors = useColors();
  const circle =
    tone === 'neutral'
      ? { bg: colors.bg.subtle, fg: colors.text.secondary }
      : { bg: colors[tone].subtle, fg: colors[tone].text };
  return (
    <View
      testID={testID}
      style={{
        alignItems: 'center',
        gap: spacing[3],
        paddingVertical: spacing[10],
        paddingHorizontal: spacing[4],
      }}
    >
      <View
        style={{
          width: CIRCLE,
          height: CIRCLE,
          borderRadius: radius.full,
          backgroundColor: circle.bg,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Icon size={layout.iconSize.xl} strokeWidth={layout.iconStroke} color={circle.fg} />
      </View>
      <Text variant="title2" align="center" accessibilityRole="header">
        {title}
      </Text>
      {text ? (
        <Text variant="callout" tone="secondary" align="center">
          {text}
        </Text>
      ) : null}
      {footnote ? (
        <Text variant="footnote" tone="tertiary" align="center">
          {footnote}
        </Text>
      ) : null}
      {action ? <Button label={action.label} onPress={action.onPress} size="md" /> : null}
    </View>
  );
}

/** A failed load in the place of its content, with a retry (design.md § 5). */
export function ErrorState({
  error,
  onRetry,
  testID,
}: {
  error: unknown;
  onRetry: () => void;
  testID?: string;
}) {
  const { text, footnote } = errorNotice(error);
  return (
    <EmptyState
      icon={CircleAlertIcon}
      title="Něco se pokazilo"
      // The general text only repeats the title and the button.
      text={text === GENERIC_ERROR_CS ? undefined : text}
      footnote={footnote}
      action={{ label: 'Zkusit znovu', onPress: onRetry }}
      {...(testID === undefined ? {} : { testID })}
    />
  );
}
