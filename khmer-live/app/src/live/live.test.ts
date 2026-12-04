import { describe, expect, it } from 'vitest';
import { TranscriptAssembler, audioMessage, durationMs, fromBase64, looksLikeQuota, parseServer, setupMessage, toBase64, wsAddress, type LiveEvent, type LiveGrant } from './protocol';
import { GrantError, LiveSession, type LiveStop, type SocketLike } from './session';

/**
 * 3.5: Gemini Live wire format, subtitle assembly and the reconnecting session, against a FAKE socket and a fake
 * token source. Nothing here talks to Google: these tests prove this app's own logic only.
 */
class FakeSocket implements SocketLike {
  sent: string[] = []; closed = false;
  onopen: (() => void) | null = null; onmessage: ((d: string) => void) | null = null; onclose: ((c: number, r: string) => void) | null = null;
  constructor(public url: string) {}
  send(t: string) { this.sent.push(t); }
  close() { this.closed = true; }
  frames(): number[] { return this.sent.filter((s) => s.includes('realtimeInput')).map((s) => fromBase64(JSON.parse(s).realtimeInput.audio.data)[0]!); }
}

function rig(o: { resumption?: boolean; urls?: string[] } = {}) {
  let now = 0;
  const timers: { at: number; fn: () => void }[] = [];
  const sockets: FakeSocket[] = [];
  const grants: [string, boolean][] = [];
  const events: string[] = [];
  const r = { now: () => now, sockets, grants, events, stop: null as null | [LiveStop, number, string], grantError: null as GrantError | null,
    session: null as unknown as LiveSession,
    async run(ms = 0) {
      const until = now + ms;
      for (;;) {
        await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
        const due = timers.filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers.splice(timers.indexOf(due), 1); now = Math.max(now, due.at); due.fn();
      }
      now = until;
    },
    async ready(i = sockets.length - 1) { sockets[i]!.onopen?.(); sockets[i]!.onmessage?.('{"setupComplete":{}}'); await r.run(); },
    frame: (tag: number) => { const f = new Uint8Array(3200); f[0] = tag; return f; },
  };
  r.session = new LiveSession({
    grant: async (handle, resumption) => {
      if (r.grantError) throw r.grantError;
      grants.push([handle, resumption]);
      return { token: `tok${grants.length}`, wsUrls: o.urls ?? ['wss://a/Constrained', 'wss://a/Plain'], setup: { model: 'models/gemini-4-live-translate' }, model: 'gemini-4-live-translate', voice: 'Kore', expiresIn: 1800, resumption: o.resumption ?? true } satisfies LiveGrant;
    },
    open: (url) => { const s = new FakeSocket(url); sockets.push(s); return s; },
    onEvent: (e: LiveEvent) => events.push(e.t),
    onState: (s) => events.push('state:' + s),
    onStop: (why, resetAt, detail) => { r.stop = [why, resetAt, detail]; },
    now: () => now,
    timers: { set: (fn, ms) => { const t = { at: now + ms, fn }; timers.push(t); return t; }, clear: (h) => { const i = timers.indexOf(h as { at: number; fn: () => void }); if (i >= 0) timers.splice(i, 1); } },
  });
  return r;
}

describe('Gemini Live wire format', () => {
  it('parses every server message the engine uses and ignores what it does not know', () => {
    const audio = toBase64(new Uint8Array([1, 2, 3, 4]));
    const ev = parseServer(JSON.stringify({ serverContent: { inputTranscription: { text: 'Bonsoir', languageCode: 'fr-FR' }, modelTurn: { parts: [{ inlineData: { mimeType: 'audio/pcm;rate=24000', data: audio } }] }, outputTranscription: { text: 'សួស្តី' }, turnComplete: true }, usageMetadata: { totalTokenCount: 321 } }));
    expect(ev.map((e) => e.t)).toEqual(['input', 'audio', 'output', 'turn', 'usage']);
    expect(ev[1]).toMatchObject({ t: 'audio' }); expect((ev[1] as { pcm: Uint8Array }).pcm.length).toBe(4);
    expect(parseServer('{"setupComplete":{}}')).toEqual([{ t: 'ready' }]);
    expect(parseServer('{"goAway":{"timeLeft":"5s"}}')).toEqual([{ t: 'goAway', ms: 5000 }]);
    expect(parseServer('{"sessionResumptionUpdate":{"newHandle":"h1","resumable":true}}')).toEqual([{ t: 'handle', handle: 'h1' }]);
    expect(parseServer('{"sessionResumptionUpdate":{"newHandle":"","resumable":false}}')).toEqual([]);
    expect(parseServer('not json')).toEqual([]); expect(parseServer('{"somethingNew":1}')).toEqual([]);
    expect(durationMs('4.500s')).toBe(4500);
  });

  it('client messages have the documented shape; the token is only ever in the socket address', () => {
    expect(JSON.parse(audioMessage(new Uint8Array([9, 8])))).toEqual({ realtimeInput: { audio: { data: 'CQg=', mimeType: 'audio/pcm;rate=16000' } } });
    expect(JSON.parse(setupMessage({ setup: { model: 'models/x' } }))).toEqual({ setup: { model: 'models/x' } });
    expect(wsAddress('wss://h/p', 'a/b')).toBe('wss://h/p?access_token=a%2Fb');
    expect(looksLikeQuota('RESOURCE_EXHAUSTED: quota')).toBe(true); expect(looksLikeQuota('going away')).toBe(false);
  });

  it('subtitles are numbered once and cut at sentence ends or turns', () => {
    const out: string[] = [];
    const a = new TranscriptAssembler((l) => out.push(`${l.id}|${l.src}|${l.text}|${l.done}`), { minChars: 10, maxChars: 220, maxAgeMs: 12000 });
    a.input('Good evening', 'en', 0); a.output('សួស្តី', 100);
    expect(out.at(-1)).toBe('1|Good evening|សួស្តី|false');
    a.output('លោកអ្នកទាំងអស់គ្នា។', 200);
    expect(out.at(-1)!.endsWith('|true')).toBe(true); expect(a.currentId).toBe(2);
    a.cut(); expect(out.filter((s) => s.endsWith('|true')).length).toBe(1);
    a.output('បន្ត', 300); a.cut();
    expect(out.at(-1)).toBe('2||បន្ត|true');
  });
});

describe('Gemini Live session', () => {
  it('sound heard before the connection is ready is sent once, in order', async () => {
    const r = rig();
    r.session.start(); r.session.sendAudio(r.frame(1)); r.session.sendAudio(r.frame(2)); await r.run();
    expect(r.sockets[0]!.url).toBe('wss://a/Constrained?access_token=tok1');
    expect(r.sockets[0]!.sent).toEqual([]);
    await r.ready();
    expect(r.sockets[0]!.sent[0]).toContain('"setup"');
    r.session.sendAudio(r.frame(3));
    expect(r.sockets[0]!.frames()).toEqual([1, 2, 3]);
    expect(r.session.stats.state).toBe('live');
  });

  it('a goAway replaces the connection at a quiet moment without losing or repeating sound', async () => {
    const r = rig();
    r.session.start(); await r.run(); await r.ready();
    r.sockets[0]!.onmessage!('{"sessionResumptionUpdate":{"newHandle":"H1","resumable":true}}');
    r.session.sendAudio(r.frame(1));
    r.sockets[0]!.onmessage!('{"goAway":{"timeLeft":"10s"}}');
    r.session.sendAudio(r.frame(2)); r.session.sendAudio(r.frame(3));
    expect(r.sockets[0]!.frames()).toEqual([1]);
    r.sockets[0]!.onmessage!('{"serverContent":{"turnComplete":true}}'); await r.run();
    expect(r.sockets[0]!.closed).toBe(true); expect(r.sockets.length).toBe(2);
    expect(r.grants[1]).toEqual(['H1', true]); // a NEW single-use token, with the resumption handle
    await r.ready();
    expect(r.sockets[1]!.frames()).toEqual([2, 3]);
    expect(r.session.stats).toMatchObject({ reconnections: 1, resumption: 'used', droppedMs: 0 });
    expect(r.stop).toBeNull();
  });

  it('without a quiet moment the connection is replaced before the deadline', async () => {
    const r = rig();
    r.session.start(); await r.run(); await r.ready();
    r.sockets[0]!.onmessage!('{"goAway":{"timeLeft":"3s"}}');
    await r.run(1400); expect(r.sockets.length).toBe(1);
    await r.run(200); expect(r.sockets.length).toBe(2);
  });

  it('resumption that Google rejects is dropped, then the second address is tried', async () => {
    const r = rig();
    r.session.start(); await r.run();
    r.sockets[0]!.onopen!(); r.sockets[0]!.onclose!(1007, 'unknown field'); await r.run();
    expect(r.grants[1]).toEqual(['', false]); expect(r.session.stats.resumption).toBe('rejected');
    r.sockets[1]!.onclose!(1006, ''); await r.run();
    expect(r.sockets[2]!.url).toBe('wss://a/Plain?access_token=tok3');
    await r.ready();
    expect(r.session.stats.state).toBe('live'); expect(r.stop).toBeNull();
  });

  it('a quota refusal stops the engine and nothing else is tried', async () => {
    const r = rig();
    r.session.start(); await r.run(); await r.ready(); await r.run(60000);
    r.sockets[0]!.onclose!(1011, 'RESOURCE_EXHAUSTED: quota exceeded'); await r.run(10000);
    expect(r.stop?.[0]).toBe('quota'); expect(r.sockets.length).toBe(1);

    const s = rig(); s.grantError = new GrantError('quota', 1234);
    s.session.start(); await s.run(10000);
    expect(s.stop).toEqual(['quota', 1234, 'quota']); expect(s.sockets.length).toBe(0);
    const n = rig(); n.grantError = new GrantError('not_approved');
    n.session.start(); await n.run(); expect(n.stop?.[0]).toBe('not_approved');
  });

  it('three failed connections in a row stop the engine; a normal end reconnects; close() sends nothing more', async () => {
    const r = rig({ resumption: false, urls: ['wss://a/Only'] });
    r.session.start(); await r.run();
    for (let i = 0; i < 3; i++) { r.sockets[i]!.onclose!(1006, ''); await r.run(2000); }
    expect(r.stop?.[0]).toBe('unavailable'); expect(r.sockets.length).toBe(3);

    const ok = rig({ resumption: false });
    ok.session.start(); await ok.run(); await ok.ready(); await ok.run(600000);
    ok.sockets[0]!.onclose!(1000, ''); await ok.run();
    expect(ok.sockets.length).toBe(2); expect(ok.session.stats.reconnections).toBe(1); expect(ok.stop).toBeNull();
    ok.session.close(); ok.session.sendAudio(ok.frame(1));
    expect(ok.sockets[1]!.closed).toBe(true); expect(ok.sockets[1]!.frames()).toEqual([]);
  });

  it('no connection to the token server is retried, then given up', async () => {
    const r = rig(); r.grantError = new GrantError('network');
    r.session.start(); await r.run(5000);
    expect(r.stop?.[0]).toBe('unavailable'); expect(r.sockets.length).toBe(0);
  });
});
