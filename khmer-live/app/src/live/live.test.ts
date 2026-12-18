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
  let now = 0; let online = true;
  const timers: { at: number; fn: () => void }[] = [];
  const sockets: FakeSocket[] = [];
  const grants: [string, boolean][] = [];
  const events: string[] = [];
  const r = { now: () => now, setOnline: (v: boolean) => { online = v; }, sockets, grants, events, stop: null as null | [LiveStop, number, string], grantError: null as GrantError | null,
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
    online: () => online,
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
    // 3.6.1: a goAway means this session is ending (Google's limit): a NEW single-use token and a new session
    expect(r.grants[1]).toEqual(['', true]);
    await r.ready();
    expect(r.sockets[1]!.frames()).toEqual([2, 3]);
    expect(r.session.stats).toMatchObject({ reconnections: 1, droppedMs: 0 });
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
    ok.session.start(); await ok.run(); await ok.ready();
    for (let t = 0; t < 600; t += 10) { ok.session.sendAudio(ok.frame(1)); await ok.run(10000); }
    ok.sockets[0]!.onclose!(1000, ''); await ok.run();
    expect(ok.sockets.length).toBe(2); expect(ok.session.stats.reconnections).toBe(1); expect(ok.stop).toBeNull();
    ok.session.close(); ok.session.sendAudio(ok.frame(1));
    expect(ok.sockets[1]!.closed).toBe(true); expect(ok.sockets[1]!.frames()).toEqual([]);
  });

  it('3.6.1: no network is waited out (never ends the engine), then it carries on by itself', async () => {
    const r = rig(); r.grantError = new GrantError('network'); r.setOnline(false);
    r.session.start(); await r.run(10 * 60_000);
    expect(r.stop).toBeNull(); expect(r.sockets.length).toBe(0); expect(r.session.stats.state).toBe('offline');
    expect(r.events).toContain('state:offline');
    r.grantError = null; r.setOnline(true); await r.run(16_000); await r.ready();
    expect(r.session.stats.state).toBe('live'); expect(r.stop).toBeNull();
    // 4.1.1: the token request failing while the device IS online is our server not answering: waited out the
    // same way, but never called "no internet"
    const u = rig(); u.grantError = new GrantError('network');
    u.session.start(); await u.run(10 * 60_000);
    expect(u.stop).toBeNull(); expect(u.session.stats.state).toBe('unreachable'); expect(u.events).not.toContain('state:offline');
    u.grantError = null; await u.run(16_000); await u.ready();
    expect(u.session.stats.state).toBe('live');
    // a busy token server (429/5xx) is Gemini not answering: three in a row → Standard
    const b = rig(); b.grantError = new GrantError('busy', 0, 'HTTP 503');
    b.session.start(); await b.run(10_000);
    expect(b.stop?.[0]).toBe('unavailable');
  });

  it('4.1.1: a 429 on the token is waited out as long as the server said and never counts toward the fallback', async () => {
    const r = rig(); r.grantError = new GrantError('rate_limited', 40, 'rate_limited'); // the server: try again at t = 40 s
    r.session.start(); await r.run(1000);
    expect(r.session.stats.state).toBe('waiting'); expect(r.session.stats.waitUntil).toBe(40_000); expect(r.events).toContain('state:waiting');
    await r.run(5 * 60_000); // refused again and again: still waiting, never "unavailable"
    expect(r.stop).toBeNull(); expect(r.sockets.length).toBe(0);
    r.grantError = null; await r.run(2000); await r.ready();
    expect(r.session.stats.state).toBe('live'); expect(r.stop).toBeNull();
  });

  it('3.6.1: hiccups spread over a long session never add up to a stop (failures count afresh after a stable connection)', async () => {
    const r = rig({ resumption: false });
    r.session.start(); await r.run(); await r.ready();
    for (let i = 0; i < 6; i++) {
      for (let t = 0; t < 60; t += 5) { r.session.sendAudio(r.frame(1)); await r.run(5000); }
      r.sockets[r.sockets.length - 1]!.onclose!(1011, 'internal error'); await r.run(2000); await r.ready();
    }
    expect(r.stop).toBeNull(); expect(r.session.stats.state).toBe('live');
    expect(r.session.stats.recoveries).toBeGreaterThanOrEqual(6);
  });

  it('3.6.1: a connection that fails while the device has no network only waits; Google refusing while online counts', async () => {
    const r = rig({ resumption: false });
    r.session.start(); await r.run(); r.setOnline(false);
    for (let i = 0; i < 6; i++) { const n = r.sockets.length; r.sockets[n - 1]!.onclose!(1006, ''); while (r.sockets.length === n) await r.run(1000); }
    await r.run(30_000); // and a connection that never answers while offline is not a failure either
    expect(r.stop).toBeNull(); expect(r.session.stats.state).toBe('offline');
    r.setOnline(true); const n = r.sockets.length; while (r.sockets.length === n) await r.run(1000); await r.ready();
    expect(r.session.stats.state).toBe('live'); expect(r.stop).toBeNull();
    // online, three refusals in a row: Gemini is unavailable → Standard
    const k = r.sockets.length;
    for (let i = 0; i < 6 && !r.stop; i++) { r.sockets[r.sockets.length - 1]!.onclose!(1006, ''); await r.run(3000); }
    expect(r.stop?.[0]).toBe('unavailable'); expect(r.sockets.length).toBeLessThanOrEqual(k + 3);
  });

  it('3.6.1: Google closing an idle session (1008 after a long silence) waits for sound, then opens a new session', async () => {
    const r = rig();
    r.session.start(); await r.run(); await r.ready();
    r.sockets[0]!.onmessage!('{"sessionResumptionUpdate":{"newHandle":"H1","resumable":true}}');
    r.session.sendAudio(r.frame(1)); await r.run(120_000);
    r.sockets[0]!.onclose!(1008, 'inactivity'); await r.run(10 * 60_000);
    expect(r.sockets.length).toBe(1); expect(r.stop).toBeNull(); expect(r.events).toContain('state:idle');
    r.session.sendAudio(r.frame(7)); await r.run();
    expect(r.sockets.length).toBe(2); expect(r.grants[1]).toEqual(['', true]); // new session, not the expired handle
    await r.ready(); expect(r.sockets[1]!.frames()).toEqual([7]);
  });

  it('3.6.1: a resumed session that Google refuses is replaced by a new session at once (no stop)', async () => {
    const r = rig();
    r.session.start(); await r.run(); await r.ready();
    r.sockets[0]!.onmessage!('{"sessionResumptionUpdate":{"newHandle":"H1","resumable":true}}');
    for (let t = 0; t < 60; t += 5) { r.session.sendAudio(r.frame(1)); await r.run(5000); }
    r.sockets[0]!.onclose!(1000, ''); await r.run();
    expect(r.grants[1]).toEqual(['H1', true]);
    r.sockets[1]!.onopen!(); r.sockets[1]!.onclose!(1011, 'session not found'); await r.run();
    expect(r.grants[2]).toEqual(['', true]); await r.ready();
    expect(r.stop).toBeNull(); expect(r.session.stats.freshSessions).toBeGreaterThanOrEqual(1);
  });

  it('3.6.1 SIMULATED 4-hour session: goAway every 10 min, drops, a 2-minute outage and a 20-minute silence → never stops', async () => {
    const r = rig();
    r.session.start(); await r.run(); await r.ready();
    let sent = 0; let opened = 1; const HOUR = 3600;
    for (let sec = 1; sec <= 4 * HOUR; sec++) {
      const silent = sec > 3 * HOUR && sec < 3 * HOUR + 1200;
      const outage = sec > 2 * HOUR && sec < 2 * HOUR + 120;
      r.setOnline(!outage); r.grantError = outage ? new GrantError('network') : null;
      if (!silent) { r.session.sendAudio(r.frame(sec % 250)); sent++; }
      const cur = r.sockets[r.sockets.length - 1]!;
      if (sec % 600 === 0 && r.session.stats.state === 'live') cur.onmessage!('{"goAway":{"timeLeft":"50s"}}');
      if (sec % 600 === 5 && r.session.stats.state === 'live') cur.onmessage!('{"serverContent":{"turnComplete":true}}');
      if (sec % (37 * 60) === 0 && r.session.stats.state === 'live') cur.onclose!(1006, '');
      if (sec === 2 * HOUR + 1) cur.onclose!(1006, '');
      if (sec === 3 * HOUR + 200) cur.onclose!(1008, 'inactivity');
      await r.run(1000);
      if (r.sockets.length > opened) { opened = r.sockets.length; if (!outage) await r.ready(); else r.sockets[opened - 1]!.onclose!(1006, ''); }
    }
    expect(r.stop).toBeNull();
    expect(r.session.stats.state).toBe('live');
    expect(r.session.stats.reconnections).toBeGreaterThan(20);
    expect(r.session.stats.outages).toBeGreaterThanOrEqual(1);
    const delivered = r.sockets.reduce((n, k) => n + k.frames().length, 0);
    // sound is lost only while there was no network at all (≤ the 2-minute outage plus a reconnect); never repeated
    expect(sent - delivered).toBeLessThan(200); expect(delivered).toBeLessThanOrEqual(sent);
  }, 60_000);
});
