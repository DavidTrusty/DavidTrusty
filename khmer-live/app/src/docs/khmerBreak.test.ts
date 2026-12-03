import { afterEach, describe, expect, it } from 'vitest';
import { breakKhmer, hasKhmer, resetSegmenterCache, stripBreaks } from './khmerBreak';
import { Z } from './testkit';

const COENG = String.fromCharCode(0x17d2);
const graphemes = (s: string) => [...new Intl.Segmenter('km', { granularity: 'grapheme' }).segment(s)].map((g) => g.segment);

/** every break must sit on a cluster boundary of the unbroken text, before a base letter */
function expectBreaksAreSafe(original: string) {
  const broken = breakKhmer(original);
  expect(stripBreaks(broken)).toBe(stripBreaks(original));
  const bare = stripBreaks(original);
  const starts = new Set<number>();
  let pos = 0;
  for (const g of graphemes(bare)) { starts.add(pos); pos += g.length; }
  let i = 0;
  for (const ch of broken) {
    if (ch === Z) {
      expect(starts.has(i), `break inside a cluster at ${i} in ${bare}`).toBe(true);
      expect(bare[i - 1]).not.toBe(COENG);
      const next = bare.charCodeAt(i);
      expect((next >= 0x1780 && next <= 0x17b3) || (next >= 0x17e0 && next <= 0x17e9)).toBe(true);
    } else i += ch.length;
  }
}

describe('breakKhmer', () => {
  afterEach(() => resetSegmenterCache());

  it('puts a zero-width space between Khmer words', () => {
    const out = breakKhmer('កិច្ចប្រជុំបានសម្រេចអនុម័តផែនការថវិកា');
    expect(out).toContain(Z);
    expect(out.split(Z).length).toBeGreaterThanOrEqual(4);
    expect(out.split(Z)[0]).toBe('កិច្ចប្រជុំ');
    expect(stripBreaks(out)).toBe('កិច្ចប្រជុំបានសម្រេចអនុម័តផែនការថវិកា');
  });

  it('never breaks inside a cluster', () => {
    expect(breakKhmer('ស្ត្រី')).toBe('ស្ត្រី');
    for (const s of [
      'ស្ត្រី',
      'ព្រះរាជាណាចក្រកម្ពុជា',
      'ព្រះរាជាណាចក្រកម្ពុជា ជាតិ សាសនា ព្រះមហាក្សត្រ',
      'ស្ត្រីនៃព្រះរាជាណាចក្រកម្ពុជាបានចូលរួមយ៉ាងសកម្មក្នុងកិច្ចប្រជុំ។',
      'លោកស្រី ខ៖ ឯកសារមេរៀនគួរតែបកប្រែជាភាសាខ្មែរ ដើម្បីឱ្យសិក្ខាកាមងាយយល់ៗ។',
      'ខ្ញុំនឹងរៀបចំបញ្ជីឈ្មោះសិក្ខាកាម ៤០ នាក់ តម្លៃ ១២០០០៛',
    ]) expectBreaksAreSafe(s);
    // the country name stays in whole words: ព្រះរាជាណាចក្រ | កម្ពុជា
    expect(breakKhmer('ព្រះរាជាណាចក្រកម្ពុជា').split(Z)).toEqual(['ព្រះរាជាណាចក្រ', 'កម្ពុជា']);
  });

  it('does not put a break before Khmer punctuation or inside numbers', () => {
    const out = breakKhmer('កិច្ចប្រជុំបានបញ្ចប់។ ផ្សេងៗ ឆ្នាំ២០២៧');
    expect(out).not.toContain(`${Z}។`);
    expect(out).not.toContain(`${Z}ៗ`);
    expect(out).toContain('២០២៧');
  });

  it('is idempotent and keeps breaks that are already there', () => {
    const text = 'អង្គប្រជុំបានឯកភាពលើកាលវិភាគបឋម ហើយស្នើឱ្យក្រុមការងាររៀបចំរបាយការណ៍ 2027 report។';
    const once = breakKhmer(text);
    expect(breakKhmer(once)).toBe(once);
    expect(breakKhmer(breakKhmer(once))).toBe(once);
    const manual = `ក${Z}ខ`;
    expect(breakKhmer(manual)).toContain(Z);
    expect(breakKhmer(breakKhmer(manual))).toBe(breakKhmer(manual));
    expect(breakKhmer(once)).not.toContain(Z + Z);
  });

  it('leaves Latin, digits, spaces and empty text alone', () => {
    for (const s of ['', 'Hello world, réunion du 12/11/2026 à 09:00', '12 345.50 USD', 'Ms. B & M. C <test>', '会议记录']) {
      expect(breakKhmer(s)).toBe(s);
    }
    const mixed = breakKhmer('Budget 2027 ថវិកាឆ្នាំ 2027 (draft v2)');
    expect(mixed.startsWith('Budget 2027 ')).toBe(true);
    expect(mixed.endsWith(' 2027 (draft v2)')).toBe(true);
    expect(stripBreaks(mixed)).toBe('Budget 2027 ថវិកាឆ្នាំ 2027 (draft v2)');
  });

  it('returns the text unchanged when Intl.Segmenter is missing', () => {
    const intl = Intl as unknown as { Segmenter?: unknown };
    const saved = intl.Segmenter;
    try {
      intl.Segmenter = undefined;
      resetSegmenterCache();
      expect(breakKhmer('កិច្ចប្រជុំបានសម្រេច')).toBe('កិច្ចប្រជុំបានសម្រេច');
    } finally {
      intl.Segmenter = saved;
    }
  });

  it('stripBreaks removes every zero-width space; hasKhmer detects the script', () => {
    expect(stripBreaks(`ក${Z}ខ ${Z}a${Z}`)).toBe('កខ a');
    expect(hasKhmer('abc ក')).toBe(true);
    expect(hasKhmer('abc 123')).toBe(false);
  });
});
