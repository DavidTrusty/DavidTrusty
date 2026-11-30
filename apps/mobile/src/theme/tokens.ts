/**
 * KH GoPay design system — "Atelier".
 *
 * Pearl white and obsidian ink with a single electric-lime accent. Midnight blue is the secondary
 * brand colour (second card face, links). Flat surfaces with hairline borders; elevation is reserved
 * for cards and sheets. Lime is only ever used as a FILL behind obsidian text/icons (lime text on a
 * light background fails contrast). All text colours below meet WCAG AA on their intended surfaces.
 */
export const palette = {
  obsidian: '#101319',
  obsidian2: '#0B0E14',
  /** Canopy band behind the top of the hero screens (background option 5). */
  ink: '#0E1117',
  graphiteCard: '#232A38',
  graphite: '#1C2230',
  midnight: '#253C64',
  midnightSoft: '#EAF0FB',
  lime: '#C6F36B',
  limeSoft: '#EEF9D6',
  pearl: '#F5F6F8',
  white: '#FFFFFF',
  hair: '#E2E5EA',
  mist: '#EEF0F3',
  slate: '#5E6675',
  slateLight: '#6F7685',
  green: '#12804A',
  greenSoft: '#E6F5EC',
  amber: '#7A4A00',
  amberSoft: '#FFF1D6',
  amberLine: '#F0C36A',
  red: '#B42318',
  redSoft: '#FDECEA',
  violet: '#5B3FB8',
  violetSoft: '#F0ECFD',
  // Kept for components that need a fixed (theme-independent) colour.
  navy900: '#0B0E14',
  navy800: '#101319',
  blue500: '#253C64',
  amber400: '#F5B94A',
  red600: '#B42318',
  gray600: '#5E6675',
  green400: '#9BE27A',
  green600: '#12804A',
} as const;

export interface Theme {
  dark: boolean;
  /** True inside the black canopy band at the top of hero screens. */
  canopy?: boolean;
  color: {
    bg: string;
    surface: string;
    surfaceAlt: string;
    elevated: string;
    border: string;
    text: string;
    textMuted: string;
    textFaint: string;
    /** Primary action fill (obsidian in light, lime in dark). */
    accent: string;
    /** Links and secondary emphasis. */
    accentText: string;
    accentSoft: string;
    onAccent: string;
    brand: string;
    onBrand: string;
    lime: string;
    onLime: string;
    midnight: string;
    success: string;
    successSoft: string;
    warning: string;
    warningSoft: string;
    warningLine: string;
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
    bg: palette.pearl,
    surface: palette.white,
    surfaceAlt: palette.mist,
    elevated: palette.white,
    border: palette.hair,
    text: palette.obsidian,
    textMuted: palette.slate,
    textFaint: palette.slateLight,
    accent: palette.obsidian,
    accentText: palette.midnight,
    accentSoft: palette.mist,
    onAccent: palette.white,
    brand: palette.obsidian,
    onBrand: palette.white,
    lime: palette.lime,
    onLime: palette.obsidian,
    midnight: palette.midnight,
    success: palette.green,
    successSoft: palette.greenSoft,
    warning: palette.amber,
    warningSoft: palette.amberSoft,
    warningLine: palette.amberLine,
    danger: palette.red,
    dangerSoft: palette.redSoft,
    info: palette.midnight,
    infoSoft: palette.midnightSoft,
    violet: palette.violet,
    violetSoft: palette.violetSoft,
    overlay: 'rgba(16,19,25,0.5)',
    skeleton: '#E6E9EE',
  },
};

export const darkTheme: Theme = {
  dark: true,
  color: {
    bg: palette.obsidian2,
    surface: '#151A24',
    surfaceAlt: palette.graphite,
    elevated: '#171C27',
    border: '#252C3A',
    text: palette.pearl,
    textMuted: '#A3ABBA',
    textFaint: '#8A93A6',
    accent: palette.lime,
    accentText: '#C9D8F5',
    accentSoft: palette.graphite,
    onAccent: palette.obsidian,
    brand: '#1C2433',
    onBrand: palette.white,
    lime: palette.lime,
    onLime: palette.obsidian,
    midnight: '#3B5A92',
    success: '#7BD9A0',
    successSoft: '#11291D',
    warning: '#F5C36A',
    warningSoft: '#2C220F',
    warningLine: '#7A5A1E',
    danger: '#FF8A80',
    dangerSoft: '#341619',
    info: '#A9C1FF',
    infoSoft: '#16213A',
    violet: '#C4B5FD',
    violetSoft: '#231B3D',
    overlay: 'rgba(0,0,0,0.6)',
    skeleton: '#1E2533',
  },
};

/** 4-pt spacing scale. */
export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 22, xxl: 28, xxxl: 36, huge: 52 } as const;
export const radius = { sm: 10, md: 14, lg: 18, xl: 22, xxl: 28, pill: 999 } as const;

export const fonts = {
  latin: { regular: 'Manrope_400Regular', medium: 'Manrope_500Medium', semibold: 'Manrope_600SemiBold', bold: 'Manrope_700Bold', heavy: 'Manrope_800ExtraBold' },
  // Khmer needs a face with correct subscript (coeng) shaping and taller line boxes.
  khmer: { regular: 'NotoSansKhmer_400Regular', medium: 'NotoSansKhmer_500Medium', semibold: 'NotoSansKhmer_600SemiBold', bold: 'NotoSansKhmer_700Bold', heavy: 'NotoSansKhmer_700Bold' },
} as const;
// Chinese uses the platform's CJK system font (PingFang SC on iOS, Noto Sans CJK on Android), which
// the OS substitutes automatically for Han characters inside any font family.

export type TextVariant = 'display' | 'h1' | 'h2' | 'h3' | 'body' | 'bodyStrong' | 'callout' | 'caption' | 'overline' | 'amount' | 'hero';
export const type: Record<TextVariant, { size: number; line: number; weight: keyof typeof fonts.latin; tracking?: number }> = {
  hero: { size: 60, line: 66, weight: 'heavy', tracking: -2.2 },
  amount: { size: 52, line: 58, weight: 'heavy', tracking: -1.8 },
  display: { size: 36, line: 42, weight: 'heavy', tracking: -1.1 },
  h1: { size: 30, line: 36, weight: 'heavy', tracking: -0.8 },
  h2: { size: 22, line: 28, weight: 'bold', tracking: -0.4 },
  h3: { size: 17, line: 24, weight: 'bold', tracking: -0.1 },
  body: { size: 16, line: 24, weight: 'medium' },
  bodyStrong: { size: 16, line: 24, weight: 'bold' },
  callout: { size: 15, line: 21, weight: 'medium' },
  caption: { size: 13, line: 18, weight: 'medium' },
  overline: { size: 11, line: 16, weight: 'bold', tracking: 1.4 },
};

/** Khmer script stacks marks above and below the baseline: give it ~30% more line height. */
export const KHMER_LINE_SCALE = 1.32;
/** Content never grows wider than this on tablets and unfolded foldables. */
export const MAX_CONTENT_WIDTH = 560;
/** Atelier uses almost no shadow: only cards and sheets lift off the page. */
export const elevation = (dark: boolean) =>
  dark ? {} : { shadowColor: '#101319', shadowOpacity: 0.08, shadowRadius: 18, shadowOffset: { width: 0, height: 8 }, elevation: 3 };
export const motion = { fast: 140, base: 220, slow: 380 } as const;

/**
 * "Obsidian with lime horizon" (background option 5): hero screens open with a near-black band that
 * runs behind the status bar, finished with a thin lime edge and a soft lime glow. Everything inside
 * the band uses this dark sub-theme; everything below stays on the normal page colour. In dark mode
 * the band is one step lighter than the page so it still reads as a separate layer.
 */
export const canopyBand = (dark: boolean) => (dark ? '#161B26' : palette.ink);
const canopyThemes = new Map<boolean, Theme>();
export function canopyTheme(dark: boolean): Theme {
  let t = canopyThemes.get(dark);
  if (!t) {
    t = {
      dark: true,
      canopy: true,
      color: {
        ...darkTheme.color,
        bg: canopyBand(dark),
        surface: palette.graphiteCard,
        elevated: palette.graphiteCard,
        surfaceAlt: '#2A3242',
        border: '#323A4B',
        // Avatars and recipient initials become lime discs with obsidian letters on the band.
        brand: palette.lime,
        onBrand: palette.obsidian,
        skeleton: '#262D3B',
      },
    };
    canopyThemes.set(dark, t);
  }
  return t;
}
