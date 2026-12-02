import { describe, expect, it } from 'vitest';
import { Segmenter, tokenize, join } from '../../app/src/core/segmenter';

const words = (s: string) => tokenize(s).map((t) => t.key).filter(Boolean);

/** Simulate a recogniser that reveals `full` word by word (optionally revising the last word) and then finalises. */
function run(full: string, opts = {}, revise = false) {
  const seg = new Segmenter(opts);
  const toks = full.split(' ');
  const out: string[] = [];
  let now = 0;
  for (let i = 1; i <= toks.length; i++) {
    now += 150;
    let partial = toks.slice(0, i).join(' ');
    if (revise && i < toks.length) partial = toks.slice(0, i - 1).concat('xx' + i).join(' ');
    for (const u of seg.partial(partial, now)) out.push(u.text);
  }
  for (const u of seg.final(full)) out.push(u.text);
  return out;
}

describe('tokenize', () => {
  it('keeps punctuation attached and round-trips', () => {
    const s = 'Bonjour, le président a déclaré : « non ». Fin';
    expect(join(tokenize(s))).toBe(s);
    expect(words(s)).toEqual(['bonjour', 'le', 'président', 'a', 'déclaré', 'non', 'fin']);
  });
  it('splits unspaced scripts per character', () => {
    expect(tokenize('今天天气很好。').length).toBe(6);
    expect(join(tokenize('今天天气很好。'))).toBe('今天天气很好。');
    expect(tokenize('สวัสดีครับ').length).toBeGreaterThan(5);
  });
});

describe('Segmenter', () => {
  const text =
    "Le président de la République a annoncé ce matin de nouvelles mesures économiques. Elles entreront en vigueur le premier janvier, selon le ministère des Finances, et concerneront plus de deux millions de foyers qui attendent cette aide depuis longtemps. Merci";

  it('emits every word exactly once, in order', () => {
    for (const revise of [false, true]) {
      const units = run(text, {}, revise);
      expect(words(units.join(' '))).toEqual(words(text));
    }
  });

  it('cuts the first sentence before the phrase is final', () => {
    const seg = new Segmenter();
    const toks = text.split(' ');
    let firstAt = -1;
    for (let i = 1; i <= toks.length && firstAt < 0; i++) {
      if (seg.partial(toks.slice(0, i).join(' '), i * 150).length) firstAt = i;
    }
    expect(firstAt).toBeGreaterThan(0);
    expect(firstAt).toBeLessThan(20); // 13-word sentence + stability window, not the 40-word phrase
  });

  it('cuts long sentences at clause boundaries', () => {
    const units = run(text);
    expect(units.length).toBeGreaterThanOrEqual(4);
    expect(units[0]).toMatch(/économiques\.$/);
    expect(units.some((u) => /,$/.test(u))).toBe(true);
  });

  it('never emits text that is still changing', () => {
    const seg = new Segmenter({ stablePartials: 3, stableMs: 10_000 });
    expect(seg.partial('Hello there. General', 0)).toEqual([]);
    expect(seg.partial('Hello their general. Kenobi', 100)).toEqual([]);
    expect(seg.partial('Hello there, General Kenobi. You', 200)).toEqual([]);
    const out = seg.final('Hello there, General Kenobi. You are bold.');
    expect(out.map((u) => u.text)).toEqual(['Hello there, General Kenobi.', 'You are bold.']);
  });

  it('releases a stable prefix on tick when the recogniser goes quiet', () => {
    const seg = new Segmenter({ stableMs: 500 });
    expect(seg.partial('This is the first full sentence. And', 0)).toEqual([]);
    expect(seg.tick(300)).toEqual([]);
    expect(seg.tick(600).map((u) => u.text)).toEqual(['This is the first full sentence.']);
    expect(seg.final('This is the first full sentence. And more.').map((u) => u.text)).toEqual(['And more.']);
  });

  it('sentenceOnly waits for the sentence end (verb-final languages)', () => {
    const long = Array.from({ length: 30 }, (_, i) => 'w' + i).join(' ');
    const seg = new Segmenter({ sentenceOnly: true });
    let n = 0;
    const toks = long.split(' ');
    for (let i = 1; i <= toks.length; i++) n += seg.partial(toks.slice(0, i).join(' '), i * 150).length;
    expect(n).toBe(0);
    expect(seg.final(long + '.').length).toBe(1);
  });

  it('handles Chinese without spaces', () => {
    const zh = '今天上午，国家主席在北京会见了来访的法国总统。双方就经贸合作交换了意见。';
    const seg = new Segmenter();
    const out: string[] = [];
    for (let i = 1; i <= zh.length; i++) for (const u of seg.partial(zh.slice(0, i), i * 100)) out.push(u.text);
    for (const u of seg.final(zh)) out.push(u.text);
    expect(out.join('')).toBe(zh);
    expect(out.length).toBeGreaterThanOrEqual(2);
  });

  it('provider-marked stable text is used immediately', () => {
    const seg = new Segmenter();
    const u = seg.partial('One two three four five. Six', 0, 'One two three four five.');
    expect(u.map((x) => x.text)).toEqual(['One two three four five.']);
  });
});
