import { createContext, useContext } from 'react';

/**
 * HYBRID GLASS design tokens (approved direction, Khmer Live 3.0).
 *
 * Glacier white + Titanium graphite + subtle steel-blue. Every colour used by a screen comes from
 * here. The approved palette is in `PALETTE`; the few extra shades below it exist only to keep text
 * readable (steel-blue #8EAAD3 is a fill colour — as text on a light background it is too faint,
 * so text and icons use the deeper `accentStrong`). Semantic colours (recording, error, warning,
 * success) are reserved for those meanings.
 */
export const PALETTE = {
  bg: '#EDF1F6', // primary background
  bg2: '#F5F7FA', // secondary background
  surface: '#FFFFFF', // primary surface
  glassBorder: '#D5DDE7',
  text: '#171D26',
  text2: '#728094',
  heroTitanium: '#1C2533', // titanium interpreter panel
  navTitanium: '#1B2430', // titanium navigation
  steel: '#8EAAD3', // steel-blue accent
  ice: '#E0EAF9', // ice-blue highlight
  charcoal: '#111317', // deep charcoal
  darkSurface: '#22262B',
  platinum: '#DDE3EB',
} as const;

export type Appearance = 'hybrid' | 'glacier' | 'titanium' | 'system';

/** A panel style: the dark titanium interpreter panel in Hybrid, a frosted one in Glacier. */
export interface Panel {
  bg: string;
  glass: string;
  border: string;
  text: string;
  textDim: string;
  accent: string;
  accentText: string;
  raised: string;
}

export interface Theme {
  name: Exclude<Appearance, 'system'>;
  /** true when the PAGE is dark (status bar, keyboard) */
  dark: boolean;
  bg: string;
  bgTop: string;
  /** solid card */
  surface: string;
  /** translucent card (used with blur where available) */
  glass: string;
  border: string;
  /** inputs, segmented controls, chips */
  raised: string;
  text: string;
  textDim: string;
  textFaint: string;
  /** steel-blue FILL (buttons, active segments); put `accentText` on it */
  accent: string;
  accentText: string;
  /** steel-blue for TEXT and ICONS on the page background (contrast-safe) */
  accentStrong: string;
  /** ice-blue highlight behind selected items */
  accentSoft: string;
  /** @deprecated 2.x name, kept so older screens compile; same as accentStrong */
  turquoise: string;
  /** the interpreter panel (orb, live subtitles) */
  hero: Panel;
  /** floating navigation */
  nav: { bg: string; border: string; text: string; active: string; activeText: string };
  // semantic colours — only for their meaning
  danger: string; // errors, stop, recording
  dangerSoft: string;
  warn: string;
  warnSoft: string;
  success: string;
  successSoft: string;
  recording: string;
  shadow: string;
  /** frosted blur may be used (false = solid surfaces: setting, reduced transparency, or slow device) */
  blur: boolean;
  /** user asked for less motion */
  reduceMotion: boolean;
  /** large-text accessibility mode multiplier */
  textScale: number;
}

const titaniumPanel: Panel = {
  bg: PALETTE.heroTitanium,
  glass: 'rgba(28,37,51,0.86)',
  border: 'rgba(221,227,235,0.14)',
  text: '#F2F5F9',
  textDim: '#A7B3C3',
  accent: PALETTE.steel,
  accentText: PALETTE.charcoal,
  raised: 'rgba(255,255,255,0.08)',
};

const glacierPanel: Panel = {
  bg: '#F7F9FC',
  glass: 'rgba(255,255,255,0.72)',
  border: PALETTE.glassBorder,
  text: PALETTE.text,
  textDim: PALETTE.text2,
  accent: PALETTE.steel,
  accentText: PALETTE.charcoal,
  raised: 'rgba(23,29,38,0.05)',
};

const semanticLight = {
  danger: '#C4333B', dangerSoft: 'rgba(196,51,59,0.10)',
  warn: '#8A5B00', warnSoft: 'rgba(214,150,0,0.14)',
  success: '#1F7A4D', successSoft: 'rgba(31,122,77,0.10)',
  recording: '#D63A3A',
};
const semanticDark = {
  danger: '#FF7A7F', dangerSoft: 'rgba(255,122,127,0.14)',
  warn: '#F2C46B', warnSoft: 'rgba(242,196,107,0.14)',
  success: '#6CD3A0', successSoft: 'rgba(108,211,160,0.14)',
  recording: '#FF5A5F',
};

const base = { blur: true, reduceMotion: false, textScale: 1 };

/** Hybrid (default): Glacier page and cards, Titanium interpreter panel and navigation. */
export const hybridTheme: Theme = {
  ...base, ...semanticLight,
  name: 'hybrid', dark: false,
  bg: PALETTE.bg, bgTop: PALETTE.bg2, surface: PALETTE.surface, glass: 'rgba(255,255,255,0.70)',
  border: PALETTE.glassBorder, raised: 'rgba(23,29,38,0.05)',
  text: PALETTE.text, textDim: PALETTE.text2, textFaint: '#8E9AAB',
  accent: PALETTE.steel, accentText: PALETTE.charcoal, accentStrong: '#3D5F8F', accentSoft: PALETTE.ice, turquoise: '#3D5F8F',
  hero: titaniumPanel,
  nav: { bg: 'rgba(27,36,48,0.92)', border: 'rgba(221,227,235,0.16)', text: '#A7B3C3', active: PALETTE.steel, activeText: PALETTE.charcoal },
  shadow: 'rgba(23,29,38,0.12)',
};

/** Glacier: entirely light frosted glass. */
export const glacierTheme: Theme = {
  ...hybridTheme,
  name: 'glacier',
  hero: glacierPanel,
  nav: { bg: 'rgba(255,255,255,0.82)', border: PALETTE.glassBorder, text: PALETTE.text2, active: PALETTE.steel, activeText: PALETTE.charcoal },
};

/** Titanium: entirely dark metallic glass. */
export const titaniumTheme: Theme = {
  ...base, ...semanticDark,
  name: 'titanium', dark: true,
  bg: PALETTE.charcoal, bgTop: '#171B21', surface: PALETTE.darkSurface, glass: 'rgba(34,38,43,0.74)',
  border: 'rgba(221,227,235,0.13)', raised: 'rgba(255,255,255,0.06)',
  text: '#EEF2F7', textDim: '#A7B3C3', textFaint: '#7D899A',
  accent: PALETTE.steel, accentText: PALETTE.charcoal, accentStrong: '#A9C1E3', accentSoft: 'rgba(142,170,211,0.16)', turquoise: '#A9C1E3',
  hero: { ...titaniumPanel, bg: '#1A222E' },
  nav: { bg: 'rgba(27,36,48,0.94)', border: 'rgba(221,227,235,0.14)', text: '#A7B3C3', active: PALETTE.steel, activeText: PALETTE.charcoal },
  shadow: 'rgba(0,0,0,0.45)',
};

/** Pick the theme for an appearance. `system` follows the device: Glacier by day, Titanium by night. */
export function themeFor(appearance: Appearance, systemDark: boolean, opts: { blur?: boolean; reduceMotion?: boolean; textScale?: number } = {}): Theme {
  const t = appearance === 'glacier' ? glacierTheme : appearance === 'titanium' ? titaniumTheme : appearance === 'system' ? (systemDark ? titaniumTheme : glacierTheme) : hybridTheme;
  return { ...t, blur: opts.blur ?? true, reduceMotion: opts.reduceMotion ?? false, textScale: opts.textScale ?? 1 };
}

/** 2.x names, so older imports keep working. */
export const lightTheme = hybridTheme;
export const darkTheme = titaniumTheme;

export const ThemeContext = createContext<Theme>(hybridTheme);
export const useTheme = () => useContext(ThemeContext);

/** Kantumruy Pro (SIL Open Font License): a modern Khmer typeface with matching Latin letters. */
export const font = {
  regular: 'KantumruyPro_400Regular',
  medium: 'KantumruyPro_500Medium',
  semibold: 'KantumruyPro_600SemiBold',
  bold: 'KantumruyPro_700Bold',
};

/** Khmer stacks vowels and subscripts above and below the line: it needs generous line height. */
export const lh = (size: number) => Math.round(size * 1.75);

/** Nothing the user must press is smaller than this. */
export const TOUCH = 56;

/** One radius scale for the whole app. */
export const RADIUS = { sm: 12, md: 18, lg: 24, xl: 32, pill: 999 } as const;

/** One spacing scale. */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 18, xl: 24, xxl: 32 } as const;
