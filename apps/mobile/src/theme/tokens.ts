/**
 * KH GoPay design system — tokens.
 * Deep navy, white and a refined electric-blue accent. Flat surfaces, hairline borders, generous
 * spacing; no decorative gradients. All colour pairs used for text meet WCAG AA contrast.
 */
export const palette = {
  navy950: '#050D1A',
  navy900: '#071428',
  navy800: '#0B1F3A',
  navy700: '#12305A',
  navy600: '#1B4079',
  blue600: '#1F56E0',
  blue500: '#2F6BFF',
  blue400: '#5B8BFF',
  blue100: '#E3ECFF',
  blue50: '#F1F5FF',
  white: '#FFFFFF',
  gray50: '#F5F7FB',
  gray100: '#ECF0F6',
  gray200: '#E0E6EF',
  gray300: '#C8D1DF',
  gray500: '#6B7A90',
  gray600: '#51607A',
  green600: '#0E8A45',
  green400: '#3DD68C',
  green50: '#E7F7EE',
  amber700: '#9A5B00',
  amber400: '#F5B94A',
  amber50: '#FFF4DE',
  red600: '#C8291D',
  red400: '#FF7A6E',
  red50: '#FDECEA',
  violet600: '#6941C6',
  violet400: '#B39DFF',
  violet50: '#F1ECFE',
} as const;

export interface Theme {
  dark: boolean;
  color: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    elevated: string;
    border: string;
    text: string;
    textMuted: string;
    textFaint: string;
    accent: string;
    accentText: string;
    accentSoft: string;
    onAccent: string;
    brand: string;
    onBrand: string;
    success: string;
    successSoft: string;
    warning: string;
    warningSoft: string;
    danger: string;
    dangerSoft: string;
    info: string;
    infoSoft: string;
    violet: string;
    violetSoft: string;
    overlay: string;
    skeleton: string;
  };
}

export const lightTheme: Theme = {
  dark: false,
  color: {
    bg: palette.gray50,
    surface: palette.white,
    surfaceAlt: palette.gray100,
    elevated: palette.white,
    border: palette.gray200,
    text: palette.navy800,
    textMuted: palette.gray600,
    textFaint: palette.gray500,
    accent: palette.blue500,
    accentText: palette.blue600,
    accentSoft: palette.blue100,
    onAccent: palette.white,
    brand: palette.navy800,
    onBrand: palette.white,
    success: palette.green600,
    successSoft: palette.green50,
    warning: palette.amber700,
    warningSoft: palette.amber50,
    danger: palette.red600,
    dangerSoft: palette.red50,
    info: palette.blue600,
    infoSoft: palette.blue50,
    violet: palette.violet600,
    violetSoft: palette.violet50,
    overlay: 'rgba(7,20,40,0.55)',
    skeleton: palette.gray200,
  },
};

export const darkTheme: Theme = {
  dark: true,
  color: {
    bg: palette.navy950,
    surface: '#0D1A30',
    surfaceAlt: '#14253F',
    elevated: '#122240',
    border: '#1E3050',
    text: '#F2F5FA',
    textMuted: '#A3B1C7',
    textFaint: '#7C8CA6',
    accent: palette.blue500,
    accentText: palette.blue400,
    accentSoft: '#152B57',
    onAccent: palette.white,
    brand: '#14294B',
    onBrand: palette.white,
    success: palette.green400,
    successSoft: '#0E2A1F',
    warning: palette.amber400,
    warningSoft: '#2E2410',
    danger: palette.red400,
    dangerSoft: '#34161A',
    info: palette.blue400,
    infoSoft: '#11213F',
    violet: palette.violet400,
    violetSoft: '#221A3D',
    overlay: 'rgba(0,0,0,0.65)',
    skeleton: '#1A2B49',
  },
};

/** 4-pt spacing scale. */
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32, huge: 48 } as const;
export const radius = { sm: 8, md: 12, lg: 16, xl: 20, xxl: 28, pill: 999 } as const;

export const fonts = {
  latin: { regular: 'Inter_400Regular', medium: 'Inter_500Medium', semibold: 'Inter_600SemiBold', bold: 'Inter_700Bold' },
  // Khmer needs a font with correct subscript/coeng shaping and taller line boxes.
  khmer: { regular: 'NotoSansKhmer_400Regular', medium: 'NotoSansKhmer_500Medium', semibold: 'NotoSansKhmer_600SemiBold', bold: 'NotoSansKhmer_700Bold' },
} as const;

export type TextVariant = 'display' | 'h1' | 'h2' | 'h3' | 'body' | 'bodyStrong' | 'callout' | 'caption' | 'overline' | 'amount';
export const type: Record<TextVariant, { size: number; line: number; weight: keyof typeof fonts.latin; tracking?: number }> = {
  display: { size: 34, line: 40, weight: 'bold', tracking: -0.6 },
  h1: { size: 28, line: 34, weight: 'bold', tracking: -0.4 },
  h2: { size: 22, line: 28, weight: 'semibold', tracking: -0.2 },
  h3: { size: 17, line: 24, weight: 'semibold' },
  body: { size: 16, line: 24, weight: 'regular' },
  bodyStrong: { size: 16, line: 24, weight: 'semibold' },
  callout: { size: 14, line: 20, weight: 'medium' },
  caption: { size: 13, line: 18, weight: 'regular' },
  overline: { size: 11, line: 16, weight: 'semibold', tracking: 0.8 },
  amount: { size: 44, line: 52, weight: 'bold', tracking: -1 },
};

/** Khmer script stacks marks above and below the baseline: give it ~30% more line height. */
export const KHMER_LINE_SCALE = 1.32;
/** Content never grows wider than this on tablets and unfolded foldables. */
export const MAX_CONTENT_WIDTH = 560;
export const elevation = (dark: boolean) =>
  dark ? {} : { shadowColor: '#0B1F3A', shadowOpacity: 0.07, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 3 };
