import { describe, expect, it, beforeEach } from 'vitest';
import { DEFAULT_SETTINGS, PROTOCOL_VERSION, type AudioHeader, type ClientMsg, type ServerMsg } from '../core/protocol';
import type { LiveStop } from '../live/session';
import { engineLink, type EngineChoice } from './engineLink';
import type { Link, LinkFactory, LinkHandlers } from './link';
import { DelayMeter, liveStats, beginRun } from './liveStats';

/** A scripted inner engine: records what it is sent and lets the test speak for it. */
function fake(name: string, log: string[]) {
  const made: { h: LinkHandlers; open: boolean; audio: number }[] = [];
  const factory: LinkFactory = (h) => {
    const me = { h, open: true, audio: 0 };
    made.push(me);
    const l: Link = {
      get isOpen() { return me.open; },
      sendJson: (m: ClientMsg) => { log.push(`${name}:${m.t}`); },
      sendAudio: () => { me.audio++; },
      close: () => { if (me.open) { me.open = false; log.push(`${name}:closed`); h.onClose(); } },
    };
    setTimeout(() => { if (me.open) h.onOpen(); }, 0);
    return l;
  };
  return { factory, made };
}
const tick = () => new Promise((r) => setTimeout(r, 2));
const start = (over: Partial<ClientMsg & object> = {}): ClientMsg => ({ t: 'start', v: PROTOCOL_VERSION, token: 't', ...DEFAULT_SETTINGS, mode: 'tv', ...over } as ClientMsg);
const tr = (id: number, text: string, done = true): ServerMsg => ({ t: 'tr', id, srcLang: 'en', tgtLang: 'km', src: 's', text, done });
const head = (id: number): AudioHeader => ({ id, seq: 0, last: false, format: 'pcm', sampleRate: 24000, lang: 'km' });

function setup(want: EngineChoice) {
  const log: string[] = [];
  const std = fake('std', log), gem = fake('gem', log);
  let stopGemini: ((why: LiveStop, resetAt: number, detail: string) => void) | null = null;
  const out: ServerMsg[] = []; const audio: number[] = []; let closed = 0;
  const choice = { want };
  const factory = engineLink({ standard: std.factory, gemini: (onStop) => { stopGemini = onStop; return gem.factory; }, want: () => choice.want });
  const open = () => factory({ onOpen: () => undefined, onMessage: (m) => out.push(m), onAudio: (h) => audio.push(h.id), onClose: () => { closed++; } });
  return { log, std, gem, out, audio, open, choice, stop: (w: LiveStop, at = 0) => stopGemini!(w, at, ''), closed: () => closed };
}

beforeEach(() => { liveStats.fallbacks = []; liveStats.history = []; liveStats.run = null; });

describe('two engines behind one link (3.5)', () => {
  it('Standard is used unless Gemini Live was chosen AND the session is public media', async () => {
    const a = setup('standard'); a.open().sendJson(start()); await tick();
    expect(a.log).toEqual(['std:start']); expect(a.gem.made.length).toBe(0); expect(liveStats.active).toBe('standard');
    const b = setup('gemini'); b.open().sendJson(start({ mode: 'meeting', confidential: true } as never)); await tick();
    expect(b.log).toEqual(['std:start']); expect(b.gem.made.length).toBe(0); // a confidential meeting never reaches Gemini Live
    const c = setup('gemini'); c.open().sendJson(start({ mode: 'conversation' } as never)); await tick();
    expect(c.gem.made.length).toBe(0);
    const d = setup('gemini'); d.open().sendJson(start()); await tick();
    expect(d.log).toEqual(['gem:start']); expect(d.std.made.length).toBe(0); expect(liveStats.active).toBe('gemini');
  });

  it('a quota stop falls back to Standard with a visible notice, no duplicate lines, and only new sound', async () => {
    const s = setup('gemini');
    const link = s.open(); link.sendJson(start()); await tick();
    const g = s.gem.made[0]!;
    g.h.onMessage(tr(1, 'មួយ')); g.h.onAudio(head(1), new Uint8Array(2)); g.h.onMessage(tr(2, 'ពីរ', false));
    link.sendAudio(new Int16Array(1600));
    expect(g.audio).toBe(1);
    s.stop('quota', 777); await tick();
    expect(g.open).toBe(false); expect(s.closed()).toBe(0); // the session itself goes on
    expect(s.out.find((m) => m.t === 'error')).toMatchObject({ code: 'engine_fallback', message: 'quota', fatal: false, resetAt: 777 });
    expect(s.log).toEqual(['gem:start', 'gem:closed', 'std:start']);
    const st = s.std.made[0]!;
    link.sendAudio(new Int16Array(1600)); link.sendAudio(new Int16Array(1600));
    expect(st.audio).toBe(2); expect(g.audio).toBe(1); // nothing heard before the switch is sent again
    st.h.onMessage(tr(1, 'បី')); st.h.onAudio(head(1), new Uint8Array(2)); // Standard numbers from 1 again…
    expect(s.out.filter((m) => m.t === 'tr').map((m) => (m as { id: number }).id)).toEqual([1, 2, 3]); // …but the listener sees 3: no line is replaced
    expect(s.audio).toEqual([1, 3]);
    // late messages from the stopped engine are ignored: no overlap, no repeat
    g.h.onMessage(tr(2, 'ពីរ')); g.h.onAudio(head(2), new Uint8Array(2));
    expect(s.out.filter((m) => m.t === 'tr').length).toBe(3); expect(s.audio).toEqual([1, 3]);
    expect(liveStats.active).toBe('standard'); expect(liveStats.fallbacks[0]).toMatchObject({ from: 'gemini', to: 'standard' });
  });

  it('after a fallback a reconnect stays on Standard; a new Start tries the chosen engine again', async () => {
    const s = setup('gemini');
    s.open().sendJson(start()); await tick(); s.stop('unavailable'); await tick();
    const again = s.open(); again.sendJson(start({ resume: 'x' } as never)); await tick();
    expect(s.gem.made.length).toBe(1); expect(s.std.made.length).toBe(2);
    const fresh = s.open(); fresh.sendJson(start()); await tick();
    expect(s.gem.made.length).toBe(2);
  });

  it('Standard alone keeps its own numbering, and closing the inner engine closes the link', async () => {
    const s = setup('standard');
    const link = s.open(); link.sendJson(start()); await tick();
    s.std.made[0]!.h.onMessage(tr(5, 'x'));
    expect((s.out[0] as { id: number }).id).toBe(5);
    link.sendJson({ t: 'pause' }); expect(s.log.at(-1)).toBe('std:pause');
    s.std.made[0]!.h.onClose(); expect(s.closed()).toBe(1);
  });

  it('the delay is measured from the start of each stretch of speech', () => {
    const run = beginRun('gemini', 0);
    const d = new DelayMeter(() => liveStats.run);
    d.speech(1000); d.speech(1100); d.audio(2600); d.speech(2700); d.audio(2800); // one stretch: one sample
    d.silence(); d.speech(5000); d.audio(5900);
    expect(run.delays).toEqual([1600, 900]); expect(run.firstAudioMs).toBe(2600);
  });
});
