import type { SttCallbacks, SttProvider, SttStream, Translator, TranslateRequest, TranslateResult, TtsProvider, TtsRequest } from './types';

/**
 * SIMULATED providers for development, automated tests and the first run without API keys.
 * Nothing is really recognised or translated: the "recogniser" only detects that *someone* is
 * speaking (signal energy) and then plays back a fixed French news script; the "translator" looks
 * the sentences up in a table; the "voice" is a soft hum. The app shows a SIMULATED tag in this mode.
 */
export const SCRIPT: { lang: string; src: string; km: string }[] = [
  { lang: 'fr', src: "Bonsoir à tous, voici les titres de l'actualité de ce soir.", km: 'សួស្តីអ្នកទាំងអស់គ្នា នេះជាចំណងជើងព័ត៌មានសំខាន់ៗនៅល្ងាចនេះ។' },
  { lang: 'fr', src: 'Le président de la République a annoncé de nouvelles mesures économiques.', km: 'ប្រធានាធិបតីនៃសាធារណរដ្ឋបានប្រកាសវិធានការសេដ្ឋកិច្ចថ្មី។' },
  { lang: 'fr', src: 'Elles entreront en vigueur le 1er janvier 2027 et concerneront 2 millions de foyers.', km: 'វិធានការទាំងនេះនឹងចូលជាធរមាននៅថ្ងៃទី 1 ខែមករា ឆ្នាំ 2027 ហើយនឹងពាក់ព័ន្ធដល់គ្រួសារចំនួន 2 លាន។' },
  { lang: 'en', src: 'In other news, world leaders are meeting in Geneva to discuss climate policy.', km: 'ព័ត៌មានផ្សេងទៀត មេដឹកនាំពិភពលោកកំពុងជួបប្រជុំនៅទីក្រុងហ្សឺណែវ ដើម្បីពិភាក្សាអំពីគោលនយោបាយអាកាសធាតុ។' },
  { lang: 'en', src: 'The talks are expected to continue until Friday.', km: 'កិច្ចពិភាក្សានេះត្រូវបានរំពឹងថានឹងបន្តរហូតដល់ថ្ងៃសុក្រ។' },
  { lang: 'zh', src: '今天上午，两国外长在北京举行了会谈。', km: 'ព្រឹកនេះ រដ្ឋមន្ត្រីការបរទេសនៃប្រទេសទាំងពីរបានជួបពិភាក្សាគ្នានៅទីក្រុងប៉េកាំង។' },
];

function rms(pcm: Uint8Array): number {
  let s = 0;
  const n = Math.floor(pcm.length / 2);
  const dv = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  for (let i = 0; i < n; i++) { const v = dv.getInt16(i * 2, true) / 32768; s += v * v; }
  return n ? Math.sqrt(s / n) : 0;
}

export class MockStt implements SttProvider {
  readonly name = 'mock (simulated)';
  readonly simulated = true;
  /** words revealed per second of detected speech */
  constructor(private wordsPerSecond = 3.2) {}

  open(_languages: string[], cb: SttCallbacks): SttStream {
    let idx = 0, speechMs = 0, silenceMs = 0, revealed = 0, closed = false;
    return {
      write: (pcm) => {
        if (closed) return;
        const ms = pcm.length / 32;
        const item = SCRIPT[idx % SCRIPT.length]!;
        const words = item.lang === 'zh' ? [...item.src] : item.src.split(' ');
        const sep = item.lang === 'zh' ? '' : ' ';
        if (rms(pcm) > 0.01) {
          silenceMs = 0;
          speechMs += ms;
          const n = Math.min(words.length, Math.floor((speechMs / 1000) * this.wordsPerSecond * (item.lang === 'zh' ? 2 : 1)));
          if (n > revealed) { revealed = n; cb.onPartial(words.slice(0, n).join(sep), item.lang); }
          if (revealed >= words.length) { cb.onFinal(item.src, item.lang); idx++; speechMs = 0; revealed = 0; }
        } else {
          silenceMs += ms;
          if (silenceMs > 600 && revealed > 0) { cb.onFinal(words.slice(0, revealed).join(sep), item.lang); idx++; speechMs = 0; revealed = 0; }
        }
      },
      close: () => { closed = true; },
    };
  }
}

export class MockTranslator implements Translator {
  readonly name = 'mock (simulated)';
  readonly simulated = true;
  constructor(private delayMs = 120) {}

  async translate(req: TranslateRequest, onDelta: (d: string) => void, signal: AbortSignal): Promise<TranslateResult> {
    const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
    const hit = SCRIPT.find((s) => norm(s.src) === norm(req.text));
    let text: string;
    if (req.tgtLang !== 'km') text = `[simulated ${req.tgtLang}] ${req.text}`;
    else if (hit) text = hit.km;
    else {
      // partial sentence of the script: return the matching share of the Khmer sentence so the whole adds up
      const owner = SCRIPT.find((s) => norm(s.src).includes(norm(req.text)));
      if (owner) {
        const a = norm(owner.src).indexOf(norm(req.text)) / norm(owner.src).length;
        const b = a + norm(req.text).length / norm(owner.src).length;
        text = owner.km.slice(Math.round(a * owner.km.length), Math.round(b * owner.km.length));
      } else text = `(សាកល្បង) ${req.text}`;
    }
    const parts = text.match(/.{1,8}/gsu) ?? [];
    for (const p of parts) {
      await new Promise((r) => setTimeout(r, this.delayMs / Math.max(1, parts.length)));
      if (signal.aborted) throw new Error('aborted');
      onDelta(p);
    }
    return { text, inTokens: 300 + req.text.length, outTokens: text.length };
  }
}

export class MockTts implements TtsProvider {
  readonly name = 'mock (simulated)';
  readonly simulated = true;
  constructor(private msPerChar = 70, private delayMs = 60) {}

  async synthesize(req: TtsRequest, onChunk: (audio: Uint8Array) => void, signal: AbortSignal): Promise<void> {
    await new Promise((r) => setTimeout(r, this.delayMs));
    if (signal.aborted) return;
    const ms = Math.max(300, (req.text.length * this.msPerChar) / req.rate);
    const rate = 24000;
    const total = Math.floor((ms / 1000) * rate);
    const f0 = req.gender === 'female' ? 220 : 130;
    const chunk = 4800; // 200 ms
    for (let off = 0; off < total; off += chunk) {
      const n = Math.min(chunk, total - off);
      const buf = new Uint8Array(n * 2);
      const dv = new DataView(buf.buffer);
      for (let i = 0; i < n; i++) {
        const t = (off + i) / rate;
        // gentle syllable-like hum, fading in/out so it never clicks
        const env = Math.min(1, (off + i) / 1200, (total - off - i) / 1200) * (0.6 + 0.4 * Math.sin(2 * Math.PI * 3.5 * t));
        const v = 0.12 * env * (Math.sin(2 * Math.PI * f0 * t) + 0.4 * Math.sin(2 * Math.PI * f0 * 2 * t));
        dv.setInt16(i * 2, Math.round(v * 32767), true);
      }
      if (signal.aborted) return;
      onChunk(buf);
    }
  }
}
