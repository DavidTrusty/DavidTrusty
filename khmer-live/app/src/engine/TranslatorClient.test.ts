import { describe, expect, it } from 'vitest';
import { TranslatorClient } from './TranslatorClient';
import { wsLink, wsUrl } from './link';
import { VoiceGate, Resampler, Framer, floatToInt16 } from '../audio/pcm';
import { DEFAULT_SETTINGS, encodeAudioFrame, type ClientMsg, type ServerMsg } from '../core/protocol';
import type { AudioCallbacks, AudioIO, RouteInfo } from '../audio/types';

class FakeWS {
  static instances: FakeWS[] = [];
  readyState = 0;
  binaryType = '';
  sentJson: ClientMsg[] = [];
  sentBinary = 0;
  onopen: (() => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  constructor(public url: string) { FakeWS.instances.push(this); }
  open() { this.readyState = 1; this.onopen?.(); }
  send(d: unknown) { if (typeof d === 'string') this.sentJson.push(JSON.parse(d)); else this.sentBinary++; }
  close() { if (this.readyState === 3) return; this.readyState = 3; this.onclose?.(); }
  server(m: ServerMsg) { this.onmessage?.({ data: JSON.stringify(m) }); }
  audio(id: number, seq: number, last: boolean, n = 480) {
    const f = encodeAudioFrame({ id, seq, last, format: 'pcm', sampleRate: 24000, lang: 'km' }, new Uint8Array(n * 2));
    this.onmessage?.({ data: f.buffer });
  }
}

function setup(over: { token?: string | null; permission?: boolean; route?: RouteInfo['output'] } = {}) {
  FakeWS.instances = [];
  let cb: AudioCallbacks | null = null;
  const played: number[] = [];
  let queued = 0, flushed = 0, stopped = 0;
  const route: RouteInfo = { output: over.route ?? 'bluetooth', outputName: 'AirPods', inputs: [], inputId: '' };
  const audio: AudioIO = {
    requestPermission: async () => over.permission ?? true,
    start: async (c) => { cb = c; c.onRoute(route); },
    stop: async () => { stopped++; },
    playPcm: (p) => { played.push(p.length); },
    playEncoded: async () => {},
    queuedMs: () => queued,
    flush: () => { flushed++; },
    setVolume: () => {},
    getRoute: async () => route,
    setInput: async () => {},
  };
  let token: string | null = over.token === undefined ? 'tok' : over.token;
  const client = new TranslatorClient({
    audio, link: wsLink(() => 'https://example.com/', FakeWS as unknown as typeof WebSocket),
    getToken: async () => token, clearToken: async () => { token = null; },
  });
  const loud = () => { const f = new Int16Array(1600); for (let i = 0; i < f.length; i++) f[i] = Math.sin(i / 5) * 9000; return f; };
  const quiet = () => new Int16Array(1600);
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { client, cb: () => cb!, frame: (f: Int16Array) => cb!.onFrame(f), loud, quiet, played, setQueued: (n: number) => { queued = n; }, counts: () => ({ flushed, stopped }), tick, ws: () => FakeWS.instances.at(-1)! };
}

const ready: ServerMsg = { t: 'ready', v: 1, sessionId: 's1', simulated: true, resumed: false, providers: { stt: 'm', translate: 'm', tts: 'm' } };

describe('wsUrl', () => {
  it('maps http(s) to ws(s)', () => {
    expect(wsUrl('https://example.com/')).toBe('wss://example.com/v1/stream');
    expect(wsUrl('http://192.168.1.5:8787')).toBe('ws://192.168.1.5:8787/v1/stream');
  });
});

describe('TranslatorClient', () => {
  it('one press: connects, authenticates, streams speech, shows subtitles, plays audio', async () => {
    const s = setup();
    await s.client.start(DEFAULT_SETTINGS);
    await s.tick();
    expect(s.client.snapshot.phase).toBe('connecting');
    s.ws().open();
    expect(s.ws().sentJson[0]).toMatchObject({ t: 'start', token: 'tok', mode: 'tv' });
    s.ws().server(ready);
    expect(s.client.snapshot).toMatchObject({ phase: 'listening', simulated: true, online: true });
    s.frame(s.loud()); s.frame(s.loud());
    expect(s.ws().sentBinary).toBe(2);
    s.ws().server({ t: 'lang', code: 'fr' });
    s.ws().server({ t: 'tr', id: 1, srcLang: 'fr', tgtLang: 'km', src: 'Bonjour', text: 'សួ', done: false });
    s.ws().server({ t: 'tr', id: 1, srcLang: 'fr', tgtLang: 'km', src: 'Bonjour', text: 'សួស្តី', done: true });
    s.ws().audio(1, 0, false); s.ws().audio(1, 1, true, 0);
    expect(s.client.snapshot.lines).toHaveLength(1);
    expect(s.client.snapshot.lines[0]).toMatchObject({ text: 'សួស្តី', done: true });
    expect(s.client.snapshot.lang).toBe('fr');
    expect(s.played).toEqual([480]);
    expect(s.client.snapshot.canReplay).toBe(true);
    s.client.replay();
    expect(s.played).toEqual([480, 480]);
    await s.client.stop();
    expect(s.client.snapshot.phase).toBe('off');
    expect(s.counts().stopped).toBe(1);
  });

  it('does not upload silence and tells the server when speech stops', async () => {
    const s = setup();
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    s.ws().open(); s.ws().server(ready);
    for (let i = 0; i < 10; i++) s.frame(s.quiet());
    expect(s.ws().sentBinary).toBe(0);
    s.frame(s.loud());
    expect(s.ws().sentBinary).toBe(4); // 3 frames of pre-roll + the loud one
    for (let i = 0; i < 20; i++) s.frame(s.quiet());
    expect(s.ws().sentJson.filter((m) => m.t === 'silence')).toHaveLength(1);
    const sent = s.ws().sentBinary;
    for (let i = 0; i < 10; i++) s.frame(s.quiet());
    expect(s.ws().sentBinary).toBe(sent);
    await s.client.stop();
  });

  it('keeps speech during a dropped connection and resumes the same session', async () => {
    const s = setup();
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    const first = s.ws();
    first.open(); first.server(ready);
    first.close();
    expect(s.client.snapshot).toMatchObject({ phase: 'reconnecting', online: false });
    s.frame(s.loud()); s.frame(s.loud()); s.frame(s.loud());
    await new Promise((r) => setTimeout(r, 650));
    const second = s.ws();
    expect(second).not.toBe(first);
    second.open();
    expect(second.sentJson[0]).toMatchObject({ t: 'start', resume: 's1' });
    second.server({ ...ready, resumed: true });
    expect(second.sentBinary).toBe(3);
    expect(s.client.snapshot.phase).toBe('listening');
    await s.client.stop();
  });

  it('on the loudspeaker, the microphone is closed while the Khmer voice plays', async () => {
    const s = setup({ route: 'speaker' });
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    s.ws().open(); s.ws().server(ready);
    s.setQueued(900);
    s.frame(s.loud()); s.frame(s.loud());
    expect(s.ws().sentBinary).toBe(0);
    s.setQueued(0);
    await new Promise((r) => setTimeout(r, 400));
    s.frame(s.loud());
    expect(s.ws().sentBinary).toBe(1);
    await s.client.stop();
  });

  it('with headphones the microphone stays open while the voice plays', async () => {
    const s = setup({ route: 'bluetooth' });
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    s.ws().open(); s.ws().server(ready);
    s.setQueued(900);
    s.frame(s.loud());
    expect(s.ws().sentBinary).toBe(1);
    await s.client.stop();
  });

  it('pause stops uploading; resume continues', async () => {
    const s = setup();
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    s.ws().open(); s.ws().server(ready);
    s.client.pause();
    s.frame(s.loud());
    expect(s.ws().sentBinary).toBe(0);
    expect(s.client.snapshot.phase).toBe('paused');
    s.client.resume();
    s.frame(s.loud());
    expect(s.ws().sentBinary).toBeGreaterThan(0);
    await s.client.stop();
  });

  it('explains problems instead of failing silently', async () => {
    const a = setup({ token: null });
    await a.client.start(DEFAULT_SETTINGS);
    expect(a.client.snapshot).toMatchObject({ phase: 'off', problem: 'need_code' });

    const b = setup({ permission: false });
    await b.client.start(DEFAULT_SETTINGS);
    expect(b.client.snapshot).toMatchObject({ phase: 'off', problem: 'mic_denied' });

    const c = setup();
    await c.client.start(DEFAULT_SETTINGS); await c.tick();
    c.ws().open(); c.ws().server(ready);
    c.ws().server({ t: 'error', code: 'limit_reached', message: 'x', fatal: true });
    await c.tick();
    expect(c.client.snapshot).toMatchObject({ phase: 'off', problem: 'limit' });

    const d = setup();
    await d.client.start(DEFAULT_SETTINGS); await d.tick();
    d.ws().open(); d.ws().server(ready);
    d.ws().server({ t: 'tr', id: 1, srcLang: 'en', tgtLang: 'km', src: 'Hello', text: 'x', done: true });
    d.ws().server({ t: 'skip', id: 1, reason: 'catch_up' });
    expect(d.client.snapshot.lines[0]!.skipped).toBe('catch_up');
    expect(d.client.snapshot.notice).toBe('catch_up');
    await d.client.stop();
  });

  it('live setting changes are sent as config', async () => {
    const s = setup();
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    s.ws().open(); s.ws().server(ready);
    s.client.updateSettings({ ...DEFAULT_SETTINGS, voice: 'male', rate: 1.2 });
    expect(s.ws().sentJson.at(-1)).toEqual({ t: 'config', voice: 'male', rate: 1.2 });
    await s.client.stop();
  });
});

describe('spending protection in the client', () => {
  it('shows a used-up free allowance with the time it comes back, and stops', async () => {
    const s = setup();
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    s.ws().open(); s.ws().server(ready);
    s.ws().server({ t: 'error', code: 'free_exhausted', message: 'x', fatal: true, resetAt: 1900000000 });
    await s.tick();
    expect(s.client.snapshot).toMatchObject({ phase: 'off', problem: 'free_exhausted', resetAt: 1900000000 });
    s.client.clearProblem();
    expect(s.client.snapshot).toMatchObject({ problem: null, resetAt: null });
  });

  it('a confidential meeting with no approved service is refused with its own message', async () => {
    const s = setup();
    await s.client.start({ ...DEFAULT_SETTINGS, mode: 'meeting' }); await s.tick();
    s.ws().open();
    expect(s.ws().sentJson[0]).toMatchObject({ t: 'start', mode: 'meeting', confidential: true, spend: 'free' });
    s.ws().server({ t: 'error', code: 'not_approved', message: 'x', fatal: true });
    await s.tick();
    expect(s.client.snapshot).toMatchObject({ phase: 'off', problem: 'not_approved' });
  });

  it('changing the spending mode, or entering a confidential meeting, rebuilds the session instead of quietly carrying on', async () => {
    const s = setup();
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    const first = s.ws();
    first.open(); first.server(ready);
    s.client.updateSettings({ ...DEFAULT_SETTINGS, mode: 'meeting' }); // confidential by default
    expect(first.readyState).toBe(3);
    await new Promise((r) => setTimeout(r, 650));
    const second = s.ws();
    expect(second).not.toBe(first);
    second.open();
    expect(second.sentJson[0]).toMatchObject({ t: 'start', mode: 'meeting', confidential: true, resume: 's1' });
    second.server(ready);
    s.client.updateSettings({ ...DEFAULT_SETTINGS, mode: 'meeting', voice: 'male' }); // an ordinary change does not
    expect(second.readyState).toBe(1);
    expect(second.sentJson.at(-1)).toEqual({ t: 'config', voice: 'male' });
    await s.client.stop();
  });

  it('tells the user when the voice changes to the device voice or to subtitles only', async () => {
    const s = setup();
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    s.ws().open(); s.ws().server(ready);
    s.ws().server({ t: 'error', code: 'voice_fallback', message: 'device', fatal: false });
    expect(s.client.snapshot.notice).toBe('voice_device');
    s.ws().server({ t: 'error', code: 'voice_fallback', message: 'none', fatal: false });
    expect(s.client.snapshot.notice).toBe('voice_none');
    expect(s.client.snapshot.phase).toBe('listening'); // translation carries on
    await s.client.stop();
  });
});

describe('audio helpers', () => {
  it('VoiceGate opens on speech with pre-roll and closes after the hang time', () => {
    const g = new VoiceGate(100, 300, 200);
    const q = new Int16Array(1600), l = new Int16Array(1600).fill(8000);
    expect(g.push(q).send.length).toBe(0);
    expect(g.push(q).send.length).toBe(0);
    expect(g.push(q).send.length).toBe(0);
    expect(g.push(l).send.length).toBe(3);
    expect(g.push(q)).toMatchObject({ closed: false });
    expect(g.push(q)).toMatchObject({ closed: false });
    expect(g.push(q)).toMatchObject({ closed: true });
    expect(g.isOpen).toBe(false);
  });
  it('Resampler converts 48 kHz to 16 kHz', () => {
    const r = new Resampler(48000, 16000);
    const out = r.process(new Float32Array(4800)).length + r.process(new Float32Array(4800)).length;
    expect(Math.abs(out - 3200)).toBeLessThanOrEqual(1);
  });
  it('Framer emits fixed frames', () => {
    const got: number[] = [];
    const f = new Framer(1600, (x) => got.push(x.length));
    f.push(new Int16Array(1000)); f.push(new Int16Array(2500));
    expect(got).toEqual([1600, 1600]);
    expect(floatToInt16(Float32Array.from([1, -1, 0]))).toEqual(Int16Array.from([32767, -32768, 0]));
  });
});

// 3.3: skip to live, delay, headphones unplugged, interruptions, long outages
describe('TranslatorClient 3.3', () => {
  const live = async () => { const s = setup(); await s.client.start(DEFAULT_SETTINGS); await s.tick(); s.ws().open(); s.ws().server(ready); return s; };

  it('skipAhead stops the voice, tells the server, and ignores late audio of skipped sentences', async () => {
    const s = await live();
    s.ws().server({ t: 'tr', id: 3, srcLang: 'en', tgtLang: 'km', src: 'a', text: 'ក', done: true });
    s.ws().audio(3, 0, false);
    const before = s.played.length;
    const flushed = s.counts().flushed;
    s.client.skipAhead();
    expect(s.counts().flushed).toBe(flushed + 1);
    expect(s.ws().sentJson.at(-1)).toEqual({ t: 'skip_all' });
    expect(s.client.snapshot.notice).toBe('skipped_user');
    s.ws().audio(3, 1, true); // still in flight from before the skip
    expect(s.played.length).toBe(before);
    s.ws().audio(4, 0, true); // a new sentence plays
    expect(s.played.length).toBe(before + 1);
  });

  it('shows the delay the engine reports', async () => {
    const s = await live();
    s.ws().server({ t: 'lag', ms: 9500 });
    expect(s.client.snapshot.lagMs).toBe(9500);
    s.client.skipAhead();
    expect(s.client.snapshot.lagMs).toBe(0);
  });

  it('pauses when headphones are unplugged so the voice never jumps to the loudspeaker', async () => {
    const s = await live();
    s.cb().onRoute({ output: 'speaker', outputName: '', inputs: [], inputId: '' });
    expect(s.client.snapshot.phase).toBe('paused');
    expect(s.client.snapshot.notice).toBe('unplugged');
    expect(s.ws().sentJson.at(-1)).toEqual({ t: 'pause' });
    // the user resumes deliberately
    s.client.resume();
    expect(s.client.snapshot.phase).toBe('listening');
  });

  it('can be told not to pause when unplugged', async () => {
    const s = await live();
    s.client.setPauseOnUnplug(false);
    s.cb().onRoute({ output: 'speaker', outputName: '', inputs: [], inputId: '' });
    expect(s.client.snapshot.phase).toBe('listening');
  });

  it('a phone call pauses and the end of the call resumes; a user pause is never auto-resumed', async () => {
    const s = await live();
    s.cb().onInterruption(true);
    expect(s.client.snapshot.phase).toBe('paused');
    expect(s.client.snapshot.notice).toBe('interrupted');
    s.cb().onInterruption(false);
    expect(s.client.snapshot.phase).toBe('listening');
    s.client.pause();
    s.cb().onInterruption(true);
    s.cb().onInterruption(false);
    expect(s.client.snapshot.phase).toBe('paused');
  });

  it('a microphone session stops reconnecting after a long outage, keeps the text, and tries again on Resume', async () => {
    // 4.1.1: only microphone sessions (interpreter, meeting, conversation) pause; Live media (tv) never gives up by itself
    const s = setup(); await s.client.start({ ...DEFAULT_SETTINGS, mode: 'meeting' }); await s.tick(); s.ws().open(); s.ws().server(ready);
    s.ws().server({ t: 'tr', id: 1, srcLang: 'en', tgtLang: 'km', src: 'a', text: 'ក', done: true });
    const real = globalThis.setTimeout;
    // run reconnect timers immediately
    (globalThis as { setTimeout: unknown }).setTimeout = ((fn: () => void) => { fn(); return 0; }) as unknown as typeof setTimeout;
    try {
      for (let i = 0; i < 30 && s.client.snapshot.problem !== 'offline_paused'; i++) { s.ws().close(); await new Promise((r) => real(r, 0)); }
    } finally { (globalThis as { setTimeout: unknown }).setTimeout = real; }
    expect(s.client.snapshot).toMatchObject({ phase: 'paused', problem: 'offline_paused' });
    expect(s.client.snapshot.lines).toHaveLength(1);
    const n = FakeWS.instances.length;
    s.client.resume();
    await s.tick(); await s.tick();
    expect(FakeWS.instances.length).toBe(n + 1);
    expect(s.client.snapshot.problem).toBeNull();
  });

  it('4.2: a voice switch is one notice naming both providers; nothing playing is flushed, nothing restarts', async () => {
    const s = setup();
    await s.client.start(DEFAULT_SETTINGS); await s.tick();
    s.ws().open(); s.ws().server(ready);
    const ws = s.ws();
    ws.server({ t: 'error', code: 'voice_fallback', message: 'switch:azure:gemini:quota', fatal: false, resetAt: 1_900_000_000 });
    expect(s.client.snapshot.notice).toBe('voice_switch');
    expect(s.client.snapshot.voiceSwitch).toEqual({ from: 'azure', to: 'gemini', why: 'quota' });
    expect(s.client.snapshot.waitUntil).toBe(1_900_000_000_000);
    expect(s.client.snapshot.phase).toBe('listening');
    expect(s.ws()).toBe(ws); // the same session: Live media is never restarted for a voice change
    await s.client.stop();
  });
});
