import { createContext, useContext } from 'react';

export interface Theme {
  dark: boolean;
  bg: string;
  bgTop: string;
  surface: string;
  raised: string;
  border: string;
  text: string;
  textDim: string;
  textFaint: string;
  accent: string;
  accentText: string; // text on accent
  accentSoft: string;
  turquoise: string;
  danger: string;
  dangerSoft: string;
  warn: string;
  warnSoft: string;
}

export const darkTheme: Theme = {
  dark: true,
  bg: '#081425',
  bgTop: '#0C1D36',
  surface: '#10223F',
  raised: '#18305A',
  border: '#22406F',
  text: '#F2F7FF',
  textDim: '#A9BCD8',
  textFaint: '#6F86A8',
  accent: '#2ED8A7',
  accentText: '#04241B',
  accentSoft: 'rgba(46,216,167,0.14)',
  turquoise: '#3CCBE0',
  danger: '#FF6B6B',
  dangerSoft: 'rgba(255,107,107,0.14)',
  warn: '#FFC857',
  warnSoft: 'rgba(255,200,87,0.14)',
};

export const lightTheme: Theme = {
  dark: false,
  bg: '#F2F6FB',
  bgTop: '#FFFFFF',
  surface: '#FFFFFF',
  raised: '#E8EFF8',
  border: '#CBD8E8',
  text: '#0B1B33',
  textDim: '#40546F',
  textFaint: '#71839B',
  accent: '#0B8F6C',
  accentText: '#FFFFFF',
  accentSoft: 'rgba(11,143,108,0.12)',
  turquoise: '#0C7F95',
  danger: '#C8322F',
  dangerSoft: 'rgba(200,50,47,0.10)',
  warn: '#8A5A00',
  warnSoft: 'rgba(214,150,0,0.16)',
};

export const ThemeContext = createContext<Theme>(darkTheme);
export const useTheme = () => useContext(ThemeContext);

/** Kantumruy Pro: a modern Khmer typeface with matching Latin letters. */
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
