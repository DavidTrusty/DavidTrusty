import { describe, expect, it } from 'vitest';
import { batches, containRect, LiveOcrPlan, normalise, overlayFont, readingKey, SegmentCache, validBox, worthTranslating, type OcrBlock } from './overlay';
import { mainLang } from './ocr';

const B = (text: string, lang = 'en'): OcrBlock => ({ text, lang, box: [0.1, 0.1, 0.5, 0.2] });

describe('3.8 camera overlays: cache, live plan, geometry', () => {
  it('normalises whitespace and ignores noise', () => {
    expect(normalise('  EXIT \n  here ')).toBe('EXIT here');
    expect(worthTranslating('—')).toBe(false);
    expect(worthTranslating('a')).toBe(false);
    expect(worthTranslating('OK')).toBe(true);
    expect(worthTranslating('出口')).toBe(true);
  });
  it('a reading is the same whatever the order of its blocks', () => {
    expect(readingKey([B('EXIT'), B('Push')])).toBe(readingKey([B('Push'), B(' EXIT ')]));
    expect(readingKey([B('!!')])).toBe('');
  });
  it('the cache knows a text per language and style, and lists only what is missing', () => {
    const c = new SegmentCache(3);
    c.set('km', 'everyday', 'EXIT', 'ច្រកចេញ');
    expect(c.missing('km', 'everyday', [B('EXIT'), B('Push'), B('Push'), B('·')])).toEqual(['Push']);
    expect(c.missing('km', 'formal', [B('EXIT')])).toEqual(['EXIT']);
    expect(c.fill('km', 'everyday', [B(' EXIT ')], true)[0]!.tr).toBe('ច្រកចេញ');
    expect(c.hits).toBe(1);
    c.set('km', 'everyday', 'a1', 'x'); c.set('km', 'everyday', 'a2', 'x'); c.set('km', 'everyday', 'a3', 'x');
    expect(c.size).toBe(3);
    expect(c.get('km', 'everyday', 'EXIT')).toBeUndefined(); // least recently used went first
  });
  it('requests are split as the server accepts them', () => {
    expect(batches(['a', 'b', 'c'], 2)).toEqual([['a', 'b'], ['c']]);
    expect(batches(Array(6).fill('y'.repeat(1000))).map((b) => b.length)).toEqual([4, 2]); // ≤ 4 800 characters per request
    expect(batches(['z'.repeat(5000)])[0]![0]!.length).toBe(1000);
    expect(batches([])).toEqual([]);
  });
  it('live: nothing is sent until the same new text is read twice, one request at a time, capped per minute', () => {
    const p = new LiveOcrPlan({ readEveryMs: 900, stableReads: 2, maxPerMinute: 2 });
    const r = [B('EXIT')];
    expect(p.step([], [], 0)).toBe('nothing');
    expect(p.step(r, ['EXIT'], 1000)).toBe('unstable');
    expect(p.step(r, ['EXIT'], 2000)).toBe('translate');
    p.inFlight = true;
    expect(p.step(r, ['EXIT'], 3000)).toBe('busy');
    p.inFlight = false;
    expect(p.step(r, [], 4000)).toBe('cached'); // answered: nothing more to send for this sign
    expect(p.step([B('Push')], ['Push'], 5000)).toBe('unstable');
    expect(p.step([B('Push')], ['Push'], 6000)).toBe('translate');
    expect(p.step([B('Pull')], ['Pull'], 7000)).toBe('unstable');
    expect(p.step([B('Pull')], ['Pull'], 8000)).toBe('capped'); // 2 per minute
    expect(p.step([B('Pull')], ['Pull'], 63000)).toBe('translate');
  });
  it('places overlays on a picture shown with object-fit: contain and sizes the text', () => {
    expect(containRect(300, 400, 1920, 1080)).toEqual({ x: 0, y: (400 - 168.75) / 2, w: 300, h: 168.75 });
    expect(containRect(300, 400, 600, 800)).toEqual({ x: 0, y: 0, w: 300, h: 400 });
    expect(overlayFont(20)).toBe(12);
    expect(overlayFont(100, 1)).toBe(24);
    expect(overlayFont(4)).toBe(11);
    expect(validBox([0.1, 0.1, 0.2, 0.2])).toBe(true);
    expect(validBox([0.2, 0.1, 0.1, 0.2])).toBe(false);
    expect(validBox([0, 0, 1.2, 1])).toBe(false);
    expect(validBox('x')).toBe(false);
  });
  it('the main language is the one with most text', () => {
    expect(mainLang([B('Bonjour à tous', 'fr'), B('OK', 'en'), B('?', 'und')])).toBe('fr');
    expect(mainLang([B('x', 'und')])).toBe('und');
  });
});
