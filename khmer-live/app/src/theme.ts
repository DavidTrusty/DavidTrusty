import { createContext, useContext } from 'react';

/**
 * PRISM LIQUID GLASS (4.1, the owner's approved primary direction, replacing Monochrome Glass as the
 * default): frosted translucent surfaces over a softly lit Frost White page (light) or a deep Midnight
 * page (dark), with balanced Electric Blue, Aqua and Violet light. Colour comes from `PRISM`; text
 * always meets WCAG AA (theme.test.ts). Semantic colours (recording, error, warning, success,
 * SIMULATED) keep their meaning.
 *
 * MONOCHROME GLASS (3.2, now an optional appearance): pearl-white and soft-grey pages, frosted
 * white glass with thin dark hairlines in the light appearance, charcoal glass in the dark one,
 * black primary buttons with white text (pearl with black text at night), and only very subtle
 * silver / cool-grey light. No pastel or rainbow colour; colour is reserved for meaning
 * (recording, error, warning, success). `MONO` holds the owner's palette.
 *
 * The 3.0 HYBRID GLASS tokens below are kept as optional legacy appearances (Hybrid, Glacier,
 * Titanium); they are not the default.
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

/** The owner's Monochrome Glass palette (3.2). */
export const MONO = {
  bg: '#F6F7F9',
  bg2: '#EEF1F4',
  glass: 'rgba(255,255,255,0.70)',
  border: 'rgba(0,0,0,0.08)',
  text: '#111111',
  text2: '#6B7280',
  button: '#111111',
  buttonText: '#FFFFFF',
  darkBg: '#0F1113',
  darkSurface: 'rgba(255,255,255,0.06)',
  darkText: '#F5F5F5',
} as const;

/** The owner's Prism Liquid Glass palette (4.1). */
export const PRISM = {
  frost: '#F0F5FF',
  midnight: '#101827',
  blue: '#427BFF',
  aqua: '#20D9CE',
  violet: '#9370FF',
  /** amber for reconnecting (calm, not alarming) */
  amber: '#F5B547',
} as const;

export type Appearance = 'prism' | 'prismDark' | 'mono' | 'monoDark' | 'system' | 'hybrid' | 'glacier' | 'titanium';

/** The default appearance (4.1: Prism Liquid Glass Light). */
export const DEFAULT_APPEARANCE: Appearance = 'prism';

const KNOWN: Appearance[] = ['prism', 'prismDark', 'mono', 'monoDark', 'system', 'hybrid', 'glacier', 'titanium'];

/**
 * One-time moves of stored settings.
 *  - 3.2: the old default (Hybrid) became Monochrome Glass; a later deliberate choice of Hybrid is kept.
 *  - 4.1: Monochrome Glass Light/Dark become Prism Liquid Glass Light/Dark once (the owner replaced the
 *    design); System keeps following the device (now with the Prism pair); a deliberately chosen legacy
 *    appearance (Hybrid, Glacier, Titanium) is kept, and choosing Monochrome again later is kept too.
 * 'aurora'/'auroraDark' existed only in an unreleased 3.2 draft and are mapped in case a test phone kept them.
 */
export function migrateAppearance(saved: { appearance?: string; monoSeen?: boolean; prismSeen?: boolean }): { appearance: Appearance; monoSeen: true; prismSeen: true } {
  let ap = saved.appearance;
  if (ap === 'aurora') ap = 'mono'; else if (ap === 'auroraDark') ap = 'monoDark';
  if (!saved.monoSeen && (!ap || ap === 'hybrid')) ap = 'mono';
  if (!saved.prismSeen) { if (!ap || ap === 'mono') ap = 'prism'; else if (ap === 'monoDark') ap = 'prismDark'; }
  return { appearance: KNOWN.includes(ap as Appearance) ? (ap as Appearance) : DEFAULT_APPEARANCE, monoSeen: true, prismSeen: true };
}

/** Prism colour light: the gradients every Prism surface, button, orb and waveform is drawn from. */
export interface Prism {
  /** primary fill gradient (buttons, active tab, selected segment), with `accentText` on it */
  primary: [string, string];
  /** listening (blue → aqua), translating (blue → violet), speaking (aqua → cyan) */
  listen: [string, string];
  think: [string, string];
  speak: [string, string];
  /** soft coloured light behind the page (CSS radial layers) */
  aura: string;
  /** the thin refraction rim on glass (CSS gradient used as a border image / overlay) */
  rim: string;
  /** focus and active glow */
  glow: string;
  /** soft tint behind icons (blue, aqua, violet) */
  tintBlue: string;
  tintAqua: string;
  tintViolet: string;
  /** icon colours on the page for the three hues (contrast-checked) */
  iconBlue: string;
  iconAqua: string;
  iconViolet: string;
}

/** Silver light for the backdrop, glass reflections and the orb (null = legacy appearance). */
export interface Sheen {
  /** 0..1, how strongly the soft silver highlights show */
  strength: number;
}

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
  /** Prism Liquid Glass colour light; null for the Monochrome and legacy appearances */
  prism: Prism | null;
  /** 'lite' = the reduced-effects setting or a weak device: no liquid layers, glows or moving light */
  effects: 'full' | 'lite';
  /** monochrome silver light; null for the legacy Hybrid/Glacier/Titanium appearances */
  sheen: Sheen | null;
  /** selected segment / chip (a lifted white pill in Monochrome Glass, the accent fill in legacy) */
  segOn: string;
  segOnText: string;
  /** hairline used when glass is replaced by solid surfaces */
  solidBorder: string;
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

const base = { blur: true, reduceMotion: false, textScale: 1, prism: null, effects: 'full' as const };

/** Hybrid (default): Glacier page and cards, Titanium interpreter panel and navigation. */
export const hybridTheme: Theme = {
  ...base, ...semanticLight,
  name: 'hybrid', dark: false, sheen: null, segOn: PALETTE.steel, segOnText: PALETTE.charcoal, solidBorder: PALETTE.glassBorder,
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
  name: 'titanium', dark: true, sheen: null, segOn: PALETTE.steel, segOnText: PALETTE.charcoal, solidBorder: 'rgba(221,227,235,0.13)',
  bg: PALETTE.charcoal, bgTop: '#171B21', surface: PALETTE.darkSurface, glass: 'rgba(34,38,43,0.74)',
  border: 'rgba(221,227,235,0.13)', raised: 'rgba(255,255,255,0.06)',
  text: '#EEF2F7', textDim: '#A7B3C3', textFaint: '#7D899A',
  accent: PALETTE.steel, accentText: PALETTE.charcoal, accentStrong: '#A9C1E3', accentSoft: 'rgba(142,170,211,0.16)', turquoise: '#A9C1E3',
  hero: { ...titaniumPanel, bg: '#1A222E' },
  nav: { bg: 'rgba(27,36,48,0.94)', border: 'rgba(221,227,235,0.14)', text: '#A7B3C3', active: PALETTE.steel, activeText: PALETTE.charcoal },
  shadow: 'rgba(0,0,0,0.45)',
};

/** Monochrome Glass Light (default since 3.2). */
export const monoTheme: Theme = {
  ...base, ...semanticLight,
  name: 'mono', dark: false, sheen: { strength: 1 },
  bg: MONO.bg, bgTop: MONO.bg2, surface: '#FFFFFF', glass: MONO.glass,
  border: MONO.border, solidBorder: MONO.border, raised: 'rgba(0,0,0,0.045)',
  // #6B7280 (the palette's secondary text) reaches 4.5:1 on #F6F7F9 but only 4.3:1 on #EEF1F4; small
  // text needs 4.5:1 (WCAG AA), so readable secondary text uses the next shade of the same cool grey
  text: MONO.text, textDim: '#636A76', textFaint: '#9CA3AF',
  accent: MONO.button, accentText: MONO.buttonText,
  accentStrong: MONO.text, accentSoft: 'rgba(0,0,0,0.05)', turquoise: MONO.text,
  segOn: '#FFFFFF', segOnText: MONO.text,
  hero: {
    bg: '#FFFFFF', glass: 'rgba(255,255,255,0.62)', border: MONO.border,
    text: MONO.text, textDim: '#636A76', accent: MONO.button, accentText: MONO.buttonText, raised: 'rgba(0,0,0,0.05)',
  },
  nav: { bg: 'rgba(255,255,255,0.80)', border: MONO.border, text: '#636A76', active: MONO.button, activeText: MONO.buttonText },
  shadow: 'rgba(17,17,17,0.08)',
};

/** Monochrome Glass Dark: charcoal glass, pearl primary buttons with black text. */
export const monoDarkTheme: Theme = {
  ...base, ...semanticDark,
  name: 'monoDark', dark: true, sheen: { strength: 1 },
  bg: MONO.darkBg, bgTop: '#16191C', surface: '#1A1D21', glass: MONO.darkSurface,
  border: 'rgba(255,255,255,0.10)', solidBorder: 'rgba(255,255,255,0.10)', raised: 'rgba(255,255,255,0.07)',
  text: MONO.darkText, textDim: '#A1A7B0', textFaint: '#6E747C',
  accent: MONO.darkText, accentText: MONO.text,
  accentStrong: MONO.darkText, accentSoft: 'rgba(255,255,255,0.08)', turquoise: MONO.darkText,
  segOn: 'rgba(255,255,255,0.16)', segOnText: '#FFFFFF',
  hero: {
    bg: '#1A1D21', glass: 'rgba(255,255,255,0.05)', border: 'rgba(255,255,255,0.10)',
    text: MONO.darkText, textDim: '#A1A7B0', accent: MONO.darkText, accentText: MONO.text, raised: 'rgba(255,255,255,0.08)',
  },
  nav: { bg: 'rgba(22,24,27,0.82)', border: 'rgba(255,255,255,0.10)', text: '#A1A7B0', active: MONO.darkText, activeText: MONO.text },
  shadow: 'rgba(0,0,0,0.45)',
};

const prismLight: Prism = {
  primary: ['#3563E9', '#7552E8'],
  listen: [PRISM.blue, PRISM.aqua],
  think: [PRISM.blue, PRISM.violet],
  speak: [PRISM.aqua, '#5EE7F2'],
  aura: [
    'radial-gradient(60% 42% at 8% 0%, rgba(66,123,255,0.20) 0%, rgba(66,123,255,0) 70%)',
    'radial-gradient(55% 40% at 100% 12%, rgba(147,112,255,0.18) 0%, rgba(147,112,255,0) 70%)',
    'radial-gradient(60% 40% at 70% 100%, rgba(32,217,206,0.14) 0%, rgba(32,217,206,0) 70%)',
  ].join(', '),
  rim: 'linear-gradient(135deg, rgba(255,255,255,0.95) 0%, rgba(66,123,255,0.28) 40%, rgba(147,112,255,0.26) 70%, rgba(255,255,255,0.7) 100%)',
  glow: 'rgba(66,123,255,0.30)',
  tintBlue: 'rgba(66,123,255,0.12)', tintAqua: 'rgba(32,217,206,0.14)', tintViolet: 'rgba(147,112,255,0.13)',
  iconBlue: '#2F5BDB', iconAqua: '#08756F', iconViolet: '#6B3FD8',
};

const prismDarkLight: Prism = {
  primary: ['#5A8BFF', '#A58BFF'],
  listen: [PRISM.blue, PRISM.aqua],
  think: [PRISM.blue, PRISM.violet],
  speak: [PRISM.aqua, '#5EE7F2'],
  aura: [
    'radial-gradient(60% 42% at 10% 0%, rgba(66,123,255,0.26) 0%, rgba(66,123,255,0) 70%)',
    'radial-gradient(55% 45% at 100% 20%, rgba(147,112,255,0.22) 0%, rgba(147,112,255,0) 70%)',
    'radial-gradient(60% 40% at 40% 100%, rgba(32,217,206,0.14) 0%, rgba(32,217,206,0) 70%)',
  ].join(', '),
  rim: 'linear-gradient(135deg, rgba(255,255,255,0.28) 0%, rgba(32,217,206,0.22) 40%, rgba(147,112,255,0.30) 70%, rgba(255,255,255,0.10) 100%)',
  glow: 'rgba(32,217,206,0.30)',
  tintBlue: 'rgba(66,123,255,0.20)', tintAqua: 'rgba(32,217,206,0.18)', tintViolet: 'rgba(147,112,255,0.22)',
  iconBlue: '#8FB0FF', iconAqua: '#6FE7DF', iconViolet: '#B9A6FF',
};

/** Prism Liquid Glass Light (default since 4.1): frosted white glass over Frost White with blue/violet light. */
export const prismTheme: Theme = {
  ...base, ...semanticLight,
  name: 'prism', dark: false, sheen: { strength: 1 }, prism: prismLight,
  bg: PRISM.frost, bgTop: '#E6EEFF', surface: '#FFFFFF', glass: 'rgba(255,255,255,0.62)',
  border: 'rgba(66,123,255,0.14)', solidBorder: 'rgba(16,24,39,0.10)', raised: 'rgba(66,123,255,0.07)',
  text: PRISM.midnight, textDim: '#4A5670', textFaint: '#8A94AB',
  accent: '#3563E9', accentText: '#FFFFFF',
  accentStrong: '#2F5BDB', accentSoft: 'rgba(66,123,255,0.12)', turquoise: '#2F5BDB',
  segOn: '#FFFFFF', segOnText: PRISM.midnight,
  hero: {
    bg: '#FFFFFF', glass: 'rgba(255,255,255,0.55)', border: 'rgba(66,123,255,0.16)',
    text: PRISM.midnight, textDim: '#4A5670', accent: '#3563E9', accentText: '#FFFFFF', raised: 'rgba(66,123,255,0.08)',
  },
  nav: { bg: 'rgba(255,255,255,0.72)', border: 'rgba(66,123,255,0.16)', text: '#4A5670', active: '#3563E9', activeText: '#FFFFFF' },
  shadow: 'rgba(38,62,140,0.12)',
};

/** Prism Liquid Glass Dark: luminous glass over deep Midnight with soft cyan and violet light. */
export const prismDarkTheme: Theme = {
  ...base, ...semanticDark,
  name: 'prismDark', dark: true, sheen: { strength: 1 }, prism: prismDarkLight,
  bg: '#0B1222', bgTop: PRISM.midnight, surface: '#172036', glass: 'rgba(30,42,70,0.55)',
  border: 'rgba(255,255,255,0.11)', solidBorder: 'rgba(255,255,255,0.12)', raised: 'rgba(255,255,255,0.07)',
  text: PRISM.frost, textDim: '#A9B4CC', textFaint: '#6E7A94',
  accent: '#5A8BFF', accentText: PRISM.midnight,
  accentStrong: '#6FE7DF', accentSoft: 'rgba(32,217,206,0.14)', turquoise: '#6FE7DF',
  segOn: 'rgba(255,255,255,0.16)', segOnText: '#FFFFFF',
  hero: {
    bg: '#172036', glass: 'rgba(30,42,70,0.50)', border: 'rgba(255,255,255,0.12)',
    text: PRISM.frost, textDim: '#A9B4CC', accent: '#5A8BFF', accentText: PRISM.midnight, raised: 'rgba(255,255,255,0.08)',
  },
  nav: { bg: 'rgba(20,29,50,0.74)', border: 'rgba(255,255,255,0.12)', text: '#A9B4CC', active: '#5A8BFF', activeText: PRISM.midnight },
  shadow: 'rgba(0,0,0,0.50)',
};

/**
 * Pick the theme for an appearance. `system` follows the device: Prism Light by day, Prism Dark by
 * night. Monochrome Glass and the 3.0 Hybrid, Glacier and Titanium designs are optional appearances.
 * `effects: 'lite'` (the reduced-effects setting or a weak device) also implies solid surfaces.
 */
export function themeFor(appearance: Appearance, systemDark: boolean, opts: { blur?: boolean; reduceMotion?: boolean; textScale?: number; effects?: 'full' | 'lite' } = {}): Theme {
  const t = appearance === 'prismDark' ? prismDarkTheme
    : appearance === 'system' ? (systemDark ? prismDarkTheme : prismTheme)
    : appearance === 'mono' ? monoTheme : appearance === 'monoDark' ? monoDarkTheme
    : appearance === 'hybrid' ? hybridTheme : appearance === 'glacier' ? glacierTheme : appearance === 'titanium' ? titaniumTheme
    : prismTheme;
  const effects = opts.effects ?? 'full';
  return { ...t, blur: (opts.blur ?? true) && effects === 'full', reduceMotion: opts.reduceMotion ?? false, textScale: opts.textScale ?? 1, effects };
}

/**
 * A weak device gets lighter effects automatically (few CPU cores AND little memory, as the browser
 * reports them). Only a default: the user's own setting always wins.
 */
export function weakDevice(nav: { hardwareConcurrency?: number; deviceMemory?: number } | undefined): boolean {
  if (!nav) return false;
  const cores = nav.hardwareConcurrency ?? 8;
  const mem = nav.deviceMemory ?? 8;
  return cores <= 4 && mem <= 2;
}

/** 2.x names, so older imports keep working. */
export const lightTheme = hybridTheme;
export const darkTheme = titaniumTheme;

export const ThemeContext = createContext<Theme>(prismTheme);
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
export const RADIUS = { sm: 12, md: 18, lg: 26, xl: 34, pill: 999 } as const;

/** One spacing scale. */
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 18, xl: 24, xxl: 32 } as const;
