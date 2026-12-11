import { describe, expect, it } from 'vitest';
import { DEFAULT_APPEARANCE, MONO, PRISM, migrateAppearance, monoDarkTheme, monoTheme, prismDarkTheme, prismTheme, themeFor, titaniumTheme, weakDevice } from './theme';

const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
const hexes = (o: object) => JSON.stringify(o).match(/#[0-9A-Fa-f]{6}\b/g) ?? [];
const rgbas = (o: object) => JSON.stringify(o).match(/rgba\(\d+,\d+,\d+/g) ?? [];
/** a colour is grey when its R, G and B differ by little (cool greys allowed) */
const grey = (r: number, g: number, b: number) => Math.max(r, g, b) - Math.min(r, g, b) <= 24;

describe('Prism Liquid Glass appearances (4.1)', () => {
  it('Prism Light is the default appearance and the default theme', () => {
    expect(DEFAULT_APPEARANCE).toBe('prism');
    expect(themeFor('prism', false).name).toBe('prism');
    expect(themeFor('prismDark', false).name).toBe('prismDark');
  });
  it('moves Monochrome Glass to Prism once, keeps legacy and later deliberate choices', () => {
    expect(migrateAppearance({})).toEqual({ appearance: 'prism', monoSeen: true, prismSeen: true });
    expect(migrateAppearance({ appearance: 'mono', monoSeen: true }).appearance).toBe('prism');
    expect(migrateAppearance({ appearance: 'monoDark', monoSeen: true }).appearance).toBe('prismDark');
    expect(migrateAppearance({ appearance: 'system', monoSeen: true }).appearance).toBe('system');
    expect(migrateAppearance({ appearance: 'titanium', monoSeen: true }).appearance).toBe('titanium');
    // after the move, choosing Monochrome again is respected
    expect(migrateAppearance({ appearance: 'mono', monoSeen: true, prismSeen: true }).appearance).toBe('mono');
    expect(migrateAppearance({ appearance: 'nonsense', monoSeen: true, prismSeen: true }).appearance).toBe('prism');
  });
  it('3.2 history still holds: old Hybrid default → Monochrome → (4.1) Prism; deliberate Hybrid kept', () => {
    expect(migrateAppearance({ appearance: 'hybrid' }).appearance).toBe('prism');
    expect(migrateAppearance({ appearance: 'hybrid', monoSeen: true }).appearance).toBe('hybrid');
    expect(migrateAppearance({ appearance: 'auroraDark', monoSeen: true }).appearance).toBe('prismDark');
  });
  it('System follows the device with Prism Light by day and Prism Dark by night', () => {
    expect(themeFor('system', false).name).toBe('prism');
    expect(themeFor('system', true).name).toBe('prismDark');
  });
  it('uses the owner palette (Frost White, Midnight, Electric Blue, Aqua, Violet)', () => {
    expect(PRISM).toMatchObject({ frost: '#F0F5FF', midnight: '#101827', blue: '#427BFF', aqua: '#20D9CE', violet: '#9370FF' });
    expect(prismTheme).toMatchObject({ bg: '#F0F5FF', text: '#101827' });
    expect(prismDarkTheme).toMatchObject({ bgTop: '#101827', text: '#F0F5FF' });
    expect(prismTheme.prism!.listen).toEqual([PRISM.blue, PRISM.aqua]);
    expect(prismTheme.prism!.think).toEqual([PRISM.blue, PRISM.violet]);
  });
  it('Prism text, icons and both ends of every button gradient meet WCAG AA', () => {
    for (const th of [prismTheme, prismDarkTheme]) {
      for (const bg of [th.bg, th.bgTop]) {
        expect(contrast(th.text, bg), `${th.name} text`).toBeGreaterThan(7);
        expect(contrast(th.textDim, bg), `${th.name} textDim`).toBeGreaterThan(4.5);
        expect(contrast(th.accentStrong, bg), `${th.name} accentStrong`).toBeGreaterThan(4.5);
        for (const k of ['iconBlue', 'iconViolet'] as const) expect(contrast(th.prism![k], bg), `${th.name} ${k}`).toBeGreaterThan(4.5);
        expect(contrast(th.prism!.iconAqua, bg), `${th.name} iconAqua`).toBeGreaterThan(4.5);
      }
      for (const stop of th.prism!.primary) expect(contrast(th.accentText, stop), `${th.name} button ${stop}`).toBeGreaterThan(4.5);
      expect(contrast(th.accentText, th.accent)).toBeGreaterThan(4.5);
      expect(contrast(th.nav.activeText, th.nav.active)).toBeGreaterThan(4.5);
    }
  });
  it('avoids pink: no Prism colour is a pink or magenta hue', () => {
    const hue = (h: string) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); const mx = Math.max(r, g, b), mn = Math.min(r, g, b); if (mx === mn) return -1; const d = mx - mn; const x = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; return (x * 60 + 360) % 360; };
    for (const th of [prismTheme, prismDarkTheme]) {
      const { danger, dangerSoft, warn, warnSoft, success, successSoft, recording, ...rest } = th;
      void danger; void dangerSoft; void warn; void warnSoft; void success; void successSoft; void recording;
      for (const h of hexes(rest)) { const x = hue(h); expect(x < 290 || x > 345 || x === -1, `${th.name} ${h} hue ${x}`).toBe(true); }
    }
  });
  it('reduced effects turn off frosted blur; weak devices are detected only on both counts', () => {
    expect(themeFor('prism', false, { effects: 'lite' })).toMatchObject({ effects: 'lite', blur: false });
    expect(themeFor('prism', false).effects).toBe('full');
    expect(weakDevice({ hardwareConcurrency: 4, deviceMemory: 2 })).toBe(true);
    expect(weakDevice({ hardwareConcurrency: 8, deviceMemory: 2 })).toBe(false);
    expect(weakDevice({ hardwareConcurrency: 2 })).toBe(false);
    expect(weakDevice(undefined)).toBe(false);
  });
});

describe('Monochrome Glass appearances (3.2, optional since 4.1)', () => {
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
    expect(themeFor('mono', false, { blur: false, reduceMotion: true, textScale: 1.2 })).toMatchObject({ name: 'mono', blur: false, reduceMotion: true, textScale: 1.2 });
    expect(themeFor('monoDark', false).name).toBe('monoDark');
  });
});
