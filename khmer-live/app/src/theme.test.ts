import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE, MONO, migrateAppearance, monoDarkTheme, monoTheme, themeFor, titaniumTheme } from './theme';

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hexes = (o: object) => JSON.stringify(o).match(/#[0-9A-Fa-f]{6}\b/g) ?? [];
const rgbas = (o: object) => JSON.stringify(o).match(/rgba\(\d+,\d+,\d+/g) ?? [];
/** a colour is grey when its R, G and B differ by little (cool greys allowed) */
const grey = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b) <= 24;

describe('Monochrome Glass appearances (3.2)', () => {
  it('Glass Light is the default appearance and the default theme', () => {
    expect(DEFAULT_APPEARANCE).toBe('mono');
    expect(themeFor('mono', false).name).toBe('mono');
  });
  it('moves the old Hybrid default to Glass once, but keeps later deliberate choices', () => {
    expect(migrateAppearance({})).toEqual({ appearance: 'mono', monoSeen: true });
    expect(migrateAppearance({ appearance: 'hybrid' }).appearance).toBe('mono');
    expect(migrateAppearance({ appearance: 'titanium' }).appearance).toBe('titanium');
    expect(migrateAppearance({ appearance: 'hybrid', monoSeen: true }).appearance).toBe('hybrid');
    expect(migrateAppearance({ appearance: 'auroraDark', monoSeen: true }).appearance).toBe('monoDark');
    expect(migrateAppearance({ appearance: 'nonsense', monoSeen: true }).appearance).toBe('mono');
  });
  it('System follows the device with Glass Light by day and Glass Dark by night', () => {
    expect(themeFor('system', false).name).toBe('mono');
    expect(themeFor('system', true).name).toBe('monoDark');
  });
  it('keeps the 3.0 designs as optional legacy appearances', () => {
    expect(themeFor('titanium', false)).toMatchObject({ name: 'titanium', sheen: null, bg: titaniumTheme.bg });
    expect(themeFor('hybrid', false).sheen).toBeNull();
  });
  it('uses the owner palette: black buttons with white text, pearl buttons at night', () => {
    expect(monoTheme).toMatchObject({ bg: MONO.bg, bgTop: MONO.bg2, glass: MONO.glass, border: MONO.border, text: MONO.text, accent: '#111111', accentText: '#FFFFFF' });
    expect(monoDarkTheme).toMatchObject({ bg: MONO.darkBg, glass: MONO.darkSurface, text: MONO.darkText, accent: MONO.darkText, accentText: '#111111' });
  });
  it('is monochrome: every non-semantic colour is a grey (no pastel, aurora or teal)', () => {
    for (const th of [monoTheme, monoDarkTheme]) {
      const { danger, dangerSoft, warn, warnSoft, success, successSoft, recording, ...rest } = th;
      void danger; void dangerSoft; void warn; void warnSoft; void success; void successSoft; void recording;
      for (const h of hexes(rest)) expect(grey(parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)), h).toBe(true);
      for (const r of rgbas(rest)) { const [a, b, c] = r.slice(5).split(',').map(Number); expect(grey(a, b, c), r).toBe(true); }
    }
  });
  it('text and primary buttons meet WCAG AA contrast', () => {
    expect(contrast(monoTheme.text, MONO.bg)).toBeGreaterThan(7);
    expect(contrast(monoTheme.textDim, MONO.bg)).toBeGreaterThan(4.5);
    expect(contrast(monoTheme.textDim, MONO.bg2)).toBeGreaterThan(4.5);
    expect(contrast(monoTheme.accentText, monoTheme.accent)).toBeGreaterThan(7);
    expect(contrast(monoDarkTheme.text, monoDarkTheme.bg)).toBeGreaterThan(7);
    expect(contrast(monoDarkTheme.textDim, monoDarkTheme.bg)).toBeGreaterThan(4.5);
    expect(contrast(monoDarkTheme.accentText, monoDarkTheme.accent)).toBeGreaterThan(7);
  });
  it('solid surfaces, reduced motion and large text pass through', () => {
    expect(themeFor('mono', false, { blur: false, reduceMotion: true, textScale: 1.2 })).toMatchObject({ blur: false, reduceMotion: true, textScale: 1.2 });
  });
});
