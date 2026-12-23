import { typography, type ThemeColors, type TypographyRole } from '@solecheck/design/tokens';
import type { ReactNode } from 'react';
import { Text as NativeText, type TextProps, type TextStyle } from 'react-native';
import { useUiTheme } from './theme';

export type TextTone = keyof ThemeColors['text'] | 'accent' | 'danger' | 'success';

type Props = Omit<TextProps, 'style'> & {
  variant?: TypographyRole;
  tone?: TextTone;
  align?: TextStyle['textAlign'];
  /** A colour role the tones do not cover (e.g. a button label); always from the tokens. */
  color?: string;
  /** Links inside running text: colour alone would not tell them apart (design.md § 6.1). */
  underline?: boolean;
  italic?: boolean;
  children: ReactNode;
};

function toneColor(colors: ThemeColors, tone: TextTone): string {
  if (tone === 'accent') return colors.accent.text;
  if (tone === 'danger') return colors.danger.text;
  if (tone === 'success') return colors.success.text;
  return colors.text[tone];
}

/**
 * Text in a type role of the design tokens with the role's Dynamic Type cap.
 * Until Inter has loaded (or if it fails) the system font carries the text.
 */
export function Text({
  variant = 'body',
  tone = 'primary',
  align,
  color,
  underline = false,
  italic = false,
  ...props
}: Props) {
  const { colors, fontsLoaded } = useUiTheme();
  const role = typography[variant];
  return (
    <NativeText
      {...props}
      maxFontSizeMultiplier={role.maxScale ?? undefined}
      style={{
        fontSize: role.fontSize,
        lineHeight: role.lineHeight,
        letterSpacing: role.letterSpacing,
        color: color ?? toneColor(colors, tone),
        ...(fontsLoaded ? { fontFamily: role.fontFamily } : {}),
        ...('tabular' in role ? { fontVariant: ['tabular-nums'] } : {}),
        ...(underline ? { textDecorationLine: 'underline' } : {}),
        ...(italic ? { fontStyle: 'italic' } : {}),
        ...(align === undefined ? {} : { textAlign: align }),
      }}
    />
  );
}
