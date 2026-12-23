import { layout, radius, spacing } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { View } from 'react-native';
import { CircleAlertIcon, CircleCheckIcon, InfoIcon, TriangleAlertIcon, type LucideIcon } from './icons';
import { Text } from './Text';
import { useColors } from './theme';

export type BannerTone = 'info' | 'success' | 'warning' | 'danger';

const ICONS: Record<BannerTone, LucideIcon> = {
  info: InfoIcon,
  success: CircleCheckIcon,
  warning: TriangleAlertIcon,
  danger: CircleAlertIcon,
};

type Props = {
  tone: BannerTone;
  text: string;
  /** A line of its own under the text, e.g. «Kód chyby: …» (design.md § 6.9). */
  footnote?: string | undefined;
  /** After the text and stronger, e.g. the time left on K4. */
  value?: string;
  /** Off for a text that changes every second: a screen reader would never finish. */
  isAnnounced?: boolean;
  children?: ReactNode;
  testID?: string;
};

/**
 * design.md § 8.10: an in-flow notice, `*.subtle` background with icon and
 * text in `*.text`; meaning is never in the colour alone (icon + words).
 * Errors are announced to screen readers as they appear.
 */
export function Banner({ tone, text, value, footnote, isAnnounced = true, children, testID }: Props) {
  const colors = useColors();
  const palette = colors[tone];
  const Icon = ICONS[tone];
  return (
    <View
      testID={testID}
      accessibilityRole={tone === 'danger' ? 'alert' : undefined}
      accessibilityLiveRegion={isAnnounced ? 'polite' : 'none'}
      style={{
        backgroundColor: palette.subtle,
        borderRadius: radius.md,
        padding: spacing[3],
        gap: spacing[2],
      }}
    >
      <View style={{ flexDirection: 'row', gap: spacing[2], alignItems: 'flex-start' }}>
        <Icon size={layout.iconSize.md} strokeWidth={layout.iconStroke} color={palette.text} />
        <View style={{ flex: 1 }}>
          <Text variant="callout" color={palette.text}>
            {text}
            {value === undefined ? null : (
              <Text variant="price" color={palette.text}>
                {` ${value}`}
              </Text>
            )}
          </Text>
          {footnote ? (
            <Text variant="footnote" color={palette.text}>
              {footnote}
            </Text>
          ) : null}
        </View>
      </View>
      {children}
    </View>
  );
}
