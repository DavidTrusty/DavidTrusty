import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { analyzeVoice, SpeakerTracker } from '../../app/src/core/speaker';

/**
 * SYNTHETIC SPEECH (eSpeak NG, a formant synthesiser), not recordings of people. Runs only where `espeak-ng`
 * and `ffmpeg` are installed; skipped elsewhere. It is closer to speech than the pulse trains of speaker.test.ts
 * (real phoneme timing, unvoiced consonants, pauses, four languages) but proves nothing about films.
 */
const have = (cmd: string) => spawnSync(cmd, ['--version'], { stdio: 'ignore' }).status === 0 || spawnSync(cmd, ['-version'], { stdio: 'ignore' }).status === 0;
const ok = have('espeak-ng') && have('ffmpeg');
const dir = ok ? mkdtempSync(join(tmpdir(), 'kl-dub-')) : '';
const TEXT: Record<string, string> = {
  cmn: '你昨天晚上去哪里了？我一直在等你，可是你没有回来。',
  en: 'Where were you last night? I waited for hours, and you never came back.',
  fr: 'Où étais-tu hier soir ? Je t\'ai attendu pendant des heures, et tu n\'es jamais revenu.',
  ko: '어젯밤에 어디에 있었어요? 몇 시간 동안 기다렸는데 돌아오지 않았어요.',
};
function say(lang: string, variant: string, pitch?: number): Int16Array {
  const wav = join(dir, `${lang}-${variant}-${pitch ?? 'd'}.wav`), raw = wav.replace('.wav', '.raw');
  execFileSync('espeak-ng', ['-v', `${lang}+${variant}`, ...(pitch !== undefined ? ['-p', String(pitch)] : []), '-s', '150', '-w', wav, TEXT[lang]!]);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', wav, '-f', 's16le', '-ac', '1', '-ar', '16000', raw]);
  const b = readFileSync(raw);
  return new Int16Array(b.buffer, b.byteOffset, b.byteLength >> 1).slice();
}

describe.skipIf(!ok)('speaker analysis on synthetic speech (eSpeak NG; not human recordings)', () => {
  const rows: string[] = [];
  // eSpeak's own pitch settings (Hz) for these variants: the ground truth for the measurement
  const RANGE: Record<string, [number, number]> = { m1: [75, 109], m3: [80, 122], m7: [75, 125], f1: [140, 200], f2: [142, 220], f5: [160, 228] };
  it('measures the pitch eSpeak was told to use, in Chinese, English, French and Korean, and never calls a low voice high', () => {
    let low = 0, high = 0, between = 0;
    for (const lang of Object.keys(TEXT)) for (const variant of Object.keys(RANGE)) {
      const o = analyzeVoice(say(lang, variant));
      const [lo, hi] = RANGE[variant]!;
      rows.push(`${lang} ${variant} (set ${lo}–${hi} Hz): measured ${Math.round(o.f0)} Hz, spread ${o.spreadSt.toFixed(1)} st → ${o.reliable ? o.cls ?? 'between' : 'uncertain (' + o.reason + ')'}, confidence ${o.confidence}`);
      expect(o.reliable, rows.at(-1)).toBe(true);
      expect(o.f0, rows.at(-1)).toBeGreaterThan(lo * 0.9); expect(o.f0, rows.at(-1)).toBeLessThan(hi * 1.1);
      if (variant.startsWith('m')) expect(o.cls, rows.at(-1)).toBe('low');
      else if (lang !== 'cmn') expect(o.cls, rows.at(-1)).not.toBe('low'); // eSpeak's Mandarin "female" variants sit at ~145 Hz
      if (o.cls === 'low') low++; else if (o.cls === 'high') high++; else between++;
    }
    console.log(rows.join('\n') + `\n→ low ${low}, high ${high}, between ${between} of ${rows.length}`);
  });

  it('a scene: two male-sounding and one female-sounding voice taking turns keep their own voices', () => {
    const t = new SpeakerTracker('female');
    const turns = [['m3', 25], ['f1', undefined], ['m3', 25], ['m7', 75], ['f1', undefined], ['m7', 75], ['m3', 25]] as const;
    const got = turns.map(([v, p], i) => t.observe(analyzeVoice(say('en', v, p)), i * 4000));
    console.log(got.map((g, i) => `${turns[i]![0]} ${t.stats.lastF0 && ''}: speaker ${g.speaker} ${g.gender} ${g.pitchPct}%${g.held ? ' (held)' : ''}`).join(' | '));
    expect(got.map((g) => g.gender)).toEqual(['male', 'female', 'male', 'male', 'female', 'male', 'male']);
    expect(got[0]!.speaker).toBe(got[2]!.speaker); expect(got[1]!.speaker).toBe(got[4]!.speaker);
    expect(got[3]!.speaker).toBe(got[5]!.speaker); expect(got[6]!.speaker).toBe(got[0]!.speaker);
    expect(got[3]!.speaker).not.toBe(got[0]!.speaker);
  });
});
