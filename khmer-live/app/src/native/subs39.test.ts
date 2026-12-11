import { describe, expect, it } from 'vitest';
import { fromNative, matchesQuery } from './transcript';
import { MINI_SIZES, stepSize } from '../miniPlayer';

/** 3.9: output modes and floating subtitles (bridge 8), session transcript helpers, mini window sizes. SIMULATED bridge. */
describe('3.9 subtitles and transcript', () => {
  // the bridge module reads `window` once when it loads: a SIMULATED window is set up first
  const fake: { KhmerLiveNative?: object } = {};
  (globalThis as unknown as { window: object }).window = fake;

  it('search matches the Khmer line and the original words, case-insensitive', () => {
    const l = { src: 'Hello World', text: 'សួស្តីពិភពលោក' };
    expect(matchesQuery(l, '')).toBe(true);
    expect(matchesQuery(l, '  ')).toBe(true);
    expect(matchesQuery(l, 'world')).toBe(true);
    expect(matchesQuery(l, 'ពិភព')).toBe(true);
    expect(matchesQuery(l, 'bonjour')).toBe(false);
  });

  it('Android lines become transcript lines; untranslated lines are not done', () => {
    const out = fromNative([
      { id: 1, source: 'a', khmer: 'ក', lang: 'en', at: 5, failed: false },
      { id: 2, source: 'b', khmer: null, lang: 'zh', at: 6, failed: true },
    ], new Set([1]));
    expect(out[0]).toMatchObject({ id: 1, src: 'a', text: 'ក', tgtLang: 'km', done: true, bookmarked: true });
    expect(out[1]).toMatchObject({ done: false, failed: true, bookmarked: false });
  });

  it('subtitle options go to Android under the bridge names, and older apps answer nothing', async () => {
    const { DEFAULT_SUBTITLES, native } = await import('./bridge');
    const sent: string[] = [];
    fake.KhmerLiveNative = {
      info: () => JSON.stringify({ bridge: 8 }),
      setMediaOptions: (j: string) => { sent.push(j); },
      mediaDiagnostics: () => JSON.stringify({ subtitles: { output: 'subtitles', size: 'xl' } }),
      mediaTranscript: () => JSON.stringify([{ id: 3, source: 'x', khmer: 'ខ', lang: 'en', at: 1, failed: false }]),
    };
    expect(native.canSubtitles()).toBe(true);
    native.setSubtitleOptions({ output: 'voice', window: true, opacity: 60 });
    expect(JSON.parse(sent[0]!)).toEqual({ liveOutput: 'voice', subWindow: true, subOpacity: 60 });
    expect(native.subtitleOptions()).toEqual({ ...DEFAULT_SUBTITLES, output: 'subtitles', size: 'xl' });
    expect(native.mediaTranscript()[0]!.khmer).toBe('ខ');
    fake.KhmerLiveNative = { info: () => JSON.stringify({ bridge: 7 }) };
    expect(native.canSubtitles()).toBe(false);
    expect(native.mediaTranscript()).toEqual([]);
    expect(native.subtitleOptions()).toEqual(DEFAULT_SUBTITLES);
  });

  it('mini window text size steps and stops at the ends', () => {
    expect(MINI_SIZES).toEqual(['s', 'm', 'l']);
    expect(stepSize('m', 1)).toBe('l');
    expect(stepSize('l', 1)).toBe('l');
    expect(stepSize('s', -1)).toBe('s');
  });
});
