/**
 * SoleCheck design tokens: the single source for colours, type, spacing,
 * radii, elevation and motion in the mobile app.
 *
 * Spec: docs/design.md, section "Дизайн-система". Values here and in the doc
 * must match; change both in the same commit.
 *
 * Pure TypeScript, no dependencies. The programmer wires it into the app
 * (e.g. a ThemeProvider reading `useColorScheme()`), per docs/architecture.md.
 *
 * Contrast of every pair in `contrastPairs` is checked by
 * `node --test design/tokens.test.ts` (Node >= 23.6, built-in type stripping).
 */

export type ColorSchemeName = 'light' | 'dark';

/** Brand constants. The lime is fixed by the customer (decisions.md, #14). */
export const brand = {
  black: '#111111',
  lime: '#C6FF3D',
  /** Text/icon colour on lime: 12.85:1. Never put white on lime (1.18:1). */
  onLime: '#1D2A00',
} as const;

export interface StatusColors {
  /** Filled badge / button background. */
  solid: string;
  /** Label or icon on `solid`. */
  onSolid: string;
  /** Tinted callout background. */
  subtle: string;
  /** Text or icon on canvas, raised surfaces and `subtle`. */
  text: string;
}

export interface ThemeColors {
  scheme: ColorSchemeName;
  /** `expo-status-bar` style for this theme. */
  statusBar: 'dark' | 'light';
  bg: {
    /** Screen background. */
    canvas: string;
    /** Grouped areas, search field, list sections, Android nav bar. */
    subtle: string;
    /** Sheets, cards, inputs, tab bar. */
    raised: string;
    /** Chips, segmented track, secondary filled controls. */
    control: string;
    controlPressed: string;
    /** Toasts, selected chips (light), inverted elements. */
    inverse: string;
    /** Scrim under sheets and dialogs. */
    scrim: string;
    skeleton: string;
    skeletonHighlight: string;
    /** Behind seller photos before they load and around `contain` images. */
    photo: string;
  };
  text: {
    primary: string;
    secondary: string;
    /** Timestamps, placeholders, helper text. Still >= 4.5:1. */
    tertiary: string;
    /** Disabled labels. Exempt from contrast, never the only cue. */
    disabled: string;
    /** Text on `bg.inverse`. */
    inverse: string;
    /** Links and accent text. Lime only in dark theme. */
    link: string;
    /** Action label inside a toast (on `bg.inverse`). */
    toastAction: string;
  };
  border: {
    /** Dividers, decorative only. */
    subtle: string;
    /** Card and chip outlines. */
    default: string;
    /** Input, checkbox, size-chip boundaries: >= 3:1. */
    strong: string;
    /** 2 px focus ring, 2 px offset. */
    focus: string;
  };
  accent: {
    /** Lime. In light theme only as a fill with `onSolid` content. */
    solid: string;
    solidPressed: string;
    onSolid: string;
    subtle: string;
    /** Accent text or icon on canvas. */
    text: string;
  };
  action: {
    /** Default primary button: ink on light, near-white on dark. */
    primary: string;
    primaryPressed: string;
    onPrimary: string;
    /** Destructive button. */
    danger: string;
    onDanger: string;
  };
  /**
   * «Pokračovat přes Google» only. Fill, outline and label are the light and
   * dark themes of Google's sign-in branding, not our palette: do not restyle.
   * `bgPressed` is ours: the label colour at 8 % (`opacity.pressedOverlay`) over the fill.
   */
  google: {
    bg: string;
    bgPressed: string;
    fg: string;
    border: string;
  };
  /** Selected chip / size / segment. */
  selected: { bg: string; fg: string };
  success: StatusColors;
  warning: StatusColors;
  danger: StatusColors;
  info: StatusColors;
  /** The AI card is always a dark surface (brand signature), in both themes. */
  ai: {
    cardBg: string;
    cardRaised: string;
    cardBorder: string;
    cardText: string;
    cardTextSecondary: string;
    meterTrack: string;
    meterFill: string;
    /** Condition score tiers (paired with a word label, never colour alone). */
    scoreHigh: string;
    scoreMid: string;
    scoreLow: string;
  };
  chat: {
    mineBg: string;
    mineFg: string;
    mineMeta: string;
    theirsBg: string;
    theirsFg: string;
  };
  tabbar: {
    bg: string;
    border: string;
    icon: string;
    iconActive: string;
    /** Pill behind the active icon (Material-style indicator, both platforms). */
    indicator: string;
    badge: string;
    onBadge: string;
  };
}

export const light: ThemeColors = {
  scheme: 'light',
  statusBar: 'dark',
  bg: {
    canvas: '#FFFFFF',
    subtle: '#F5F5F3',
    raised: '#FFFFFF',
    control: '#F0F0EE',
    controlPressed: '#E4E4E1',
    inverse: '#111111',
    scrim: 'rgba(0, 0, 0, 0.45)',
    skeleton: '#EFEFEC',
    skeletonHighlight: '#F7F7F5',
    photo: '#F2F2EF',
  },
  text: {
    primary: '#111111',
    secondary: '#5C5C5C',
    tertiary: '#666666',
    disabled: '#A3A3A3',
    inverse: '#FFFFFF',
    link: '#3D6B00',
    toastAction: '#C6FF3D',
  },
  border: {
    subtle: '#ECECEC',
    default: '#DCDCDC',
    strong: '#858585',
    focus: '#111111',
  },
  accent: {
    solid: '#C6FF3D',
    solidPressed: '#B2EB26',
    onSolid: '#1D2A00',
    subtle: '#F1FFD6',
    text: '#3D6B00',
  },
  action: {
    primary: '#111111',
    primaryPressed: '#2E2E2E',
    onPrimary: '#FFFFFF',
    danger: '#D1343A',
    onDanger: '#FFFFFF',
  },
  google: { bg: '#FFFFFF', bgPressed: '#EDEDED', fg: '#1F1F1F', border: '#747775' },
  selected: { bg: '#111111', fg: '#FFFFFF' },
  success: { solid: '#12804A', onSolid: '#FFFFFF', subtle: '#E6F6EC', text: '#0F7A43' },
  warning: { solid: '#E8A317', onSolid: '#111111', subtle: '#FFF4DB', text: '#8A5A00' },
  danger: { solid: '#D1343A', onSolid: '#FFFFFF', subtle: '#FDECEC', text: '#C42B31' },
  info: { solid: '#1F5FBF', onSolid: '#FFFFFF', subtle: '#EAF1FC', text: '#1F5FBF' },
  ai: {
    cardBg: '#111111',
    cardRaised: '#222222',
    cardBorder: '#111111',
    cardText: '#F2F2EF',
    cardTextSecondary: '#B3B3AE',
    meterTrack: '#3A3A3A',
    meterFill: '#C6FF3D',
    scoreHigh: '#C6FF3D',
    scoreMid: '#F5B83D',
    scoreLow: '#FF7A7A',
  },
  chat: {
    mineBg: '#111111',
    mineFg: '#FFFFFF',
    mineMeta: '#B3B3AE',
    theirsBg: '#F0F0EE',
    theirsFg: '#111111',
  },
  tabbar: {
    bg: '#FFFFFF',
    border: '#ECECEC',
    icon: '#5C5C5C',
    iconActive: '#1D2A00',
    indicator: '#C6FF3D',
    badge: '#D1343A',
    onBadge: '#FFFFFF',
  },
};

export const dark: ThemeColors = {
  scheme: 'dark',
  statusBar: 'light',
  bg: {
    canvas: '#0A0A0A',
    subtle: '#121212',
    raised: '#1A1A1A',
    control: '#242424',
    controlPressed: '#2E2E2E',
    inverse: '#F2F2EF',
    scrim: 'rgba(0, 0, 0, 0.6)',
    skeleton: '#1C1C1C',
    skeletonHighlight: '#262626',
    photo: '#1A1A1A',
  },
  text: {
    primary: '#F2F2EF',
    secondary: '#B3B3AE',
    tertiary: '#94948F',
    disabled: '#5E5E5A',
    inverse: '#0A0A0A',
    link: '#C6FF3D',
    toastAction: '#3D6B00',
  },
  border: {
    subtle: '#1F1F1F',
    default: '#2E2E2E',
    strong: '#7A7A75',
    focus: '#C6FF3D',
  },
  accent: {
    solid: '#C6FF3D',
    solidPressed: '#B2EB26',
    onSolid: '#1D2A00',
    subtle: '#1E2A08',
    text: '#C6FF3D',
  },
  action: {
    primary: '#F2F2EF',
    primaryPressed: '#D6D6D1',
    onPrimary: '#0A0A0A',
    danger: '#FF7A7A',
    onDanger: '#0A0A0A',
  },
  google: { bg: '#131314', bgPressed: '#242425', fg: '#E3E3E3', border: '#8E918F' },
  selected: { bg: '#F2F2EF', fg: '#0A0A0A' },
  success: { solid: '#4CD787', onSolid: '#0A0A0A', subtle: '#0F2A1B', text: '#4CD787' },
  warning: { solid: '#F5B83D', onSolid: '#0A0A0A', subtle: '#2E2208', text: '#F5B83D' },
  danger: { solid: '#FF7A7A', onSolid: '#0A0A0A', subtle: '#3A1414', text: '#FF7A7A' },
  info: { solid: '#6EA8FF', onSolid: '#0A0A0A', subtle: '#0F1E38', text: '#6EA8FF' },
  ai: {
    cardBg: '#161616',
    cardRaised: '#222222',
    cardBorder: '#2E2E2E',
    cardText: '#F2F2EF',
    cardTextSecondary: '#B3B3AE',
    meterTrack: '#3A3A3A',
    meterFill: '#C6FF3D',
    scoreHigh: '#C6FF3D',
    scoreMid: '#F5B83D',
    scoreLow: '#FF7A7A',
  },
  chat: {
    mineBg: '#F2F2EF',
    mineFg: '#0A0A0A',
    mineMeta: '#5C5C5C',
    theirsBg: '#242424',
    theirsFg: '#F2F2EF',
  },
  tabbar: {
    bg: '#121212',
    border: '#1F1F1F',
    icon: '#B3B3AE',
    iconActive: '#1D2A00',
    indicator: '#C6FF3D',
    badge: '#FF7A7A',
    onBadge: '#0A0A0A',
  },
};

export const themes: Record<ColorSchemeName, ThemeColors> = { light, dark };

/**
 * Shoe colours of the C2 «Barva» filter and AD8, keyed by `PrimaryColor` of
 * docs/api.yaml. The same in both themes: they show the shoe, not the UI.
 * `check` is the tick on a selected swatch (>= 3:1). Always with a text label.
 */
export const swatches = {
  white: { fill: '#FFFFFF', check: '#111111' },
  black: { fill: '#111111', check: '#FFFFFF' },
  grey: { fill: '#9A9A9A', check: '#111111' },
  beige: { fill: '#D9C7A7', check: '#111111' },
  brown: { fill: '#7A4B2A', check: '#FFFFFF' },
  red: { fill: '#D1343A', check: '#FFFFFF' },
  orange: { fill: '#F07F1B', check: '#111111' },
  yellow: { fill: '#F5C518', check: '#111111' },
  green: { fill: '#2E8B47', check: '#FFFFFF' },
  blue: { fill: '#2563C9', check: '#FFFFFF' },
  purple: { fill: '#7B4BC4', check: '#FFFFFF' },
  pink: { fill: '#F08BB4', check: '#111111' },
} as const;

/** `multi` («vícebarevná»): four equal sectors, clockwise from the top; the tick sits on a `bg.raised` disc. */
export const multiSwatch = ['#D1343A', '#F5C518', '#2E8B47', '#2563C9'] as const;

/** 4-pt grid. Screen gutter is `spacing[4]` (16). */
export const spacing = {
  0: 0,
  0.5: 2,
  1: 4,
  2: 8,
  3: 12,
  4: 16,
  5: 20,
  6: 24,
  8: 32,
  10: 40,
  12: 48,
  16: 64,
} as const;

export const radius = {
  none: 0,
  xs: 6,
  /** Size chips, small badges, thumbnails in lists. */
  sm: 10,
  /** Inputs, search, rows, small buttons. */
  md: 14,
  /** Buttons, listing cards, photo slots. */
  lg: 18,
  /** AI card, sheets (top corners). */
  xl: 24,
  /** Pills: chips, badges, avatar. */
  full: 999,
} as const;

export const layout = {
  /** Horizontal screen padding. */
  gutter: 16,
  /** Gap between the two catalogue columns. */
  gridGap: 12,
  /** Minimum touch target per platform (HIG 44 pt, Material 48 dp). */
  minTarget: { ios: 44, android: 48 },
  /** Heights. */
  buttonHeight: { lg: 52, md: 44, sm: 36 },
  inputHeight: 52,
  searchHeight: 44,
  chipHeight: 36,
  /** Max readable width on tablets / landscape. */
  maxContentWidth: 640,
  iconSize: { sm: 16, md: 20, lg: 24, xl: 32 },
  iconStroke: 2,
} as const;

/**
 * Inter (Czech diacritics: full Latin Extended-A), loaded with expo-font via
 * @expo-google-fonts/inter, which works in Expo Go. Fallback: system font.
 */
export const fontFamily = {
  regular: 'Inter_400Regular',
  medium: 'Inter_500Medium',
  semibold: 'Inter_600SemiBold',
  bold: 'Inter_700Bold',
  extrabold: 'Inter_800ExtraBold',
} as const;

export interface TextStyleToken {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;
  /** Cap for `maxFontSizeMultiplier`; `null` = scale freely. */
  maxScale: number | null;
  /** Use `fontVariant: ['tabular-nums']`. */
  tabular?: boolean;
}

export const typography = {
  display: { fontFamily: fontFamily.extrabold, fontSize: 32, lineHeight: 38, letterSpacing: -0.6, maxScale: 1.6 },
  title1: { fontFamily: fontFamily.extrabold, fontSize: 26, lineHeight: 32, letterSpacing: -0.5, maxScale: 1.8 },
  title2: { fontFamily: fontFamily.bold, fontSize: 20, lineHeight: 26, letterSpacing: -0.3, maxScale: null },
  title3: { fontFamily: fontFamily.bold, fontSize: 17, lineHeight: 22, letterSpacing: -0.2, maxScale: null },
  body: { fontFamily: fontFamily.regular, fontSize: 16, lineHeight: 22, letterSpacing: 0, maxScale: null },
  bodyStrong: { fontFamily: fontFamily.semibold, fontSize: 16, lineHeight: 22, letterSpacing: 0, maxScale: null },
  callout: { fontFamily: fontFamily.regular, fontSize: 15, lineHeight: 20, letterSpacing: 0, maxScale: null },
  subhead: { fontFamily: fontFamily.medium, fontSize: 14, lineHeight: 20, letterSpacing: 0, maxScale: null },
  footnote: { fontFamily: fontFamily.regular, fontSize: 13, lineHeight: 18, letterSpacing: 0, maxScale: null },
  caption: { fontFamily: fontFamily.medium, fontSize: 12, lineHeight: 16, letterSpacing: 0.1, maxScale: 2 },
  button: { fontFamily: fontFamily.bold, fontSize: 16, lineHeight: 20, letterSpacing: 0, maxScale: 1.6 },
  buttonSmall: { fontFamily: fontFamily.semibold, fontSize: 14, lineHeight: 18, letterSpacing: 0, maxScale: 1.6 },
  tabLabel: { fontFamily: fontFamily.semibold, fontSize: 11, lineHeight: 14, letterSpacing: 0.1, maxScale: 1.3 },
  price: { fontFamily: fontFamily.extrabold, fontSize: 18, lineHeight: 22, letterSpacing: -0.2, maxScale: 1.8, tabular: true },
  priceLarge: { fontFamily: fontFamily.extrabold, fontSize: 30, lineHeight: 36, letterSpacing: -0.6, maxScale: 1.6, tabular: true },
  scoreLarge: { fontFamily: fontFamily.extrabold, fontSize: 36, lineHeight: 40, letterSpacing: -0.8, maxScale: 1.4, tabular: true },
  badge: { fontFamily: fontFamily.bold, fontSize: 12, lineHeight: 16, letterSpacing: 0, maxScale: 1.5, tabular: true },
} as const satisfies Record<string, TextStyleToken>;

export type TypographyRole = keyof typeof typography;

/** Easing as cubic-bezier control points (Reanimated `Easing.bezier(...)`). */
export const motion = {
  duration: {
    instant: 0,
    fast: 120,
    base: 200,
    slow: 320,
    /** Skeleton shimmer loop. */
    shimmer: 1200,
    /** Minimum time a toast stays (plus 60 ms per character, max 6000). */
    toast: 4000,
  },
  easing: {
    standard: [0.2, 0, 0, 1],
    decelerate: [0.05, 0.7, 0.1, 1],
    accelerate: [0.3, 0, 0.8, 0.15],
  },
  /** Reanimated `withSpring` config for sheets and press feedback. */
  spring: {
    sheet: { damping: 26, stiffness: 260, mass: 1 },
    press: { damping: 20, stiffness: 400, mass: 0.6 },
  },
  /** Pressed scale for cards and buttons (1 = off under reduce motion). */
  pressScale: 0.97,
  /**
   * Reduce motion (iOS Reduce Motion / Android "Remove animations"):
   * no scale, no shimmer (static skeleton), slides become `fast` cross-fades.
   */
  reduced: { duration: 120, pressScale: 1, shimmer: false },
} as const;

export interface ShadowToken {
  shadowColor: string;
  shadowOpacity: number;
  shadowRadius: number;
  shadowOffset: { width: number; height: number };
  /** Android `elevation`. */
  elevation: number;
}

const none: ShadowToken = {
  shadowColor: '#000000',
  shadowOpacity: 0,
  shadowRadius: 0,
  shadowOffset: { width: 0, height: 0 },
  elevation: 0,
};

/**
 * Flat UI: surfaces are separated by tone first, shadow second.
 * Dark theme uses lighter surfaces instead of shadows (shadows invisible on black).
 */
export const elevation: Record<ColorSchemeName, Record<'level0' | 'level1' | 'level2' | 'level3', ShadowToken>> = {
  light: {
    level0: none,
    /** Badges floating on photos, sticky bottom bar. */
    level1: { shadowColor: '#000000', shadowOpacity: 0.08, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
    /** Toasts, floating buttons. */
    level2: { shadowColor: '#000000', shadowOpacity: 0.12, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
    /** Sheets, dialogs. */
    level3: { shadowColor: '#000000', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  },
  dark: {
    level0: none,
    level1: { ...none, shadowOpacity: 0.4, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
    level2: { ...none, shadowOpacity: 0.5, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 4 },
    level3: { ...none, shadowOpacity: 0.6, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 8 },
  },
};

export const opacity = {
  disabled: 0.4,
  pressedOverlay: 0.08,
} as const;

/**
 * Pairs whose contrast is verified by design/tokens.test.ts and listed in
 * docs/design.md. `min`: 4.5 text, 3 large text / UI boundaries.
 */
export type ContrastPair = readonly [fg: string, bg: string, min: number, use: string];

export function contrastPairs(t: ThemeColors): ContrastPair[] {
  return [
    [t.text.primary, t.bg.canvas, 4.5, 'Основной текст на фоне'],
    [t.text.primary, t.bg.subtle, 4.5, 'Основной текст на сгруппированном фоне'],
    [t.text.primary, t.bg.control, 4.5, 'Текст чипа'],
    [t.text.secondary, t.bg.canvas, 4.5, 'Вторичный текст'],
    [t.text.secondary, t.bg.subtle, 4.5, 'Вторичный текст в секциях'],
    [t.text.secondary, t.bg.raised, 4.5, 'Вторичный текст в листах и картах'],
    [t.text.tertiary, t.bg.canvas, 4.5, 'Метки времени, подсказки'],
    [t.text.tertiary, t.bg.subtle, 4.5, 'Плейсхолдер в поиске'],
    [t.text.tertiary, t.bg.control, 4.5, 'Плейсхолдер в заполненном поле'],
    [t.text.inverse, t.bg.inverse, 4.5, 'Тост'],
    [t.text.toastAction, t.bg.inverse, 4.5, 'Действие в тосте'],
    [t.text.link, t.bg.canvas, 4.5, 'Ссылка'],
    [t.border.strong, t.bg.canvas, 3, 'Граница поля ввода'],
    [t.border.strong, t.bg.raised, 3, 'Граница поля в листе'],
    [t.border.focus, t.bg.canvas, 3, 'Кольцо фокуса'],
    [t.border.focus, t.bg.raised, 3, 'Кольцо фокуса в листе'],
    [t.accent.onSolid, t.accent.solid, 4.5, 'Текст на лаймовой кнопке'],
    [t.accent.onSolid, t.accent.solidPressed, 4.5, 'Текст на лаймовой кнопке (нажата)'],
    [t.accent.text, t.bg.canvas, 4.5, 'Акцентный текст'],
    [t.accent.text, t.accent.subtle, 4.5, 'Акцентный текст на тонированном фоне'],
    [t.action.onPrimary, t.action.primary, 4.5, 'Основная кнопка'],
    [t.action.onPrimary, t.action.primaryPressed, 4.5, 'Основная кнопка (нажата)'],
    [t.action.primary, t.bg.canvas, 3, 'Основная кнопка против фона'],
    [t.action.onDanger, t.action.danger, 4.5, 'Деструктивная кнопка'],
    [t.google.fg, t.google.bg, 4.5, 'Кнопка Google'],
    [t.google.fg, t.google.bgPressed, 4.5, 'Кнопка Google (нажата)'],
    [t.google.border, t.bg.canvas, 3, 'Контур кнопки Google на фоне'],
    [t.google.border, t.bg.raised, 3, 'Контур кнопки Google в листе'],
    [t.selected.fg, t.selected.bg, 4.5, 'Выбранный чип / размер'],
    [t.success.onSolid, t.success.solid, 4.5, 'Бейдж «Doručeno»'],
    [t.success.text, t.bg.canvas, 4.5, 'Текст успеха'],
    [t.success.text, t.success.subtle, 4.5, 'Текст в зелёной плашке'],
    [t.warning.onSolid, t.warning.solid, 4.5, 'Бейдж «Čeká na kontrolu»'],
    [t.warning.text, t.bg.canvas, 4.5, 'Текст предупреждения'],
    [t.warning.text, t.warning.subtle, 4.5, 'Текст в жёлтой плашке'],
    [t.danger.onSolid, t.danger.solid, 4.5, 'Бейдж «Zamítnuto»'],
    [t.danger.text, t.bg.canvas, 4.5, 'Текст ошибки'],
    [t.danger.text, t.danger.subtle, 4.5, 'Текст в красной плашке'],
    [t.info.onSolid, t.info.solid, 4.5, 'Бейдж «Odesláno»'],
    [t.info.text, t.bg.canvas, 4.5, 'Информационный текст'],
    [t.info.text, t.info.subtle, 4.5, 'Текст в синей плашке'],
    [t.ai.cardText, t.ai.cardBg, 4.5, 'AI-карта: текст'],
    [t.ai.cardText, t.ai.cardRaised, 4.5, 'AI-карта: цифры в плитке'],
    [t.ai.cardTextSecondary, t.ai.cardRaised, 4.5, 'AI-карта: подписи'],
    [t.ai.meterFill, t.ai.cardRaised, 3, 'AI-карта: шкала'],
    [t.ai.scoreHigh, t.ai.cardRaised, 3, 'AI-карта: точка «высокий»'],
    [t.ai.scoreMid, t.ai.cardRaised, 3, 'AI-карта: точка «средний»'],
    [t.ai.scoreLow, t.ai.cardRaised, 3, 'AI-карта: точка «низкий»'],
    [t.chat.mineFg, t.chat.mineBg, 4.5, 'Моё сообщение'],
    [t.chat.mineMeta, t.chat.mineBg, 4.5, 'Время в моём сообщении'],
    [t.chat.theirsFg, t.chat.theirsBg, 4.5, 'Сообщение собеседника'],
    [t.tabbar.icon, t.tabbar.bg, 3, 'Неактивная иконка таба'],
    [t.text.secondary, t.tabbar.bg, 4.5, 'Подпись неактивного таба'],
    [t.tabbar.iconActive, t.tabbar.indicator, 3, 'Активная иконка таба'],
    [t.tabbar.onBadge, t.tabbar.badge, 4.5, 'Бейдж непрочитанных'],
  ];
}
