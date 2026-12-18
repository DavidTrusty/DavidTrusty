import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TranslatorClient } from './TranslatorClient';
import { DEFAULT_SETTINGS, type ClientMsg, type ServerMsg, type SessionSettings } from '../core/protocol';
import type { AudioIO } from '../audio/types';
import type { Link, LinkFactory, LinkHandlers } from './link';
import { NETLOG_KEY, readNetLog, recordNet, clearNetLog } from './netLog';
import { orbState, noticeText } from '../ui/liveState';
import { strings } from '../i18n';

/**
 * 4.1.1 continuity of the web engine (TranslatorClient): honest causes, Live media never gives up by itself,
 * one retry timer, Retry-After respected, immediate retry when the network comes back. FAKE engine link.
 */

class MemStorage { m = new Map<string, string>(); getItem(k: string) { return this.m.get(k) ?? null; } setItem(k: string, v: string) { this.m.set(k, v); } removeItem(k: string) { this.m.delete(k); } }

/** A scriptable engine: each connection attempt is answered by `plan` (ready, or an error + close). */
function rig(o: { offline?: () => boolean } = {}) {
  const links: { h: LinkHandlers; open: boolean; sent: ClientMsg[] }[] = [];
  let plan: (n: number) => { ready: true } | { cause: string; resetAt?: number } = () => ({ ready: true });
  const factory: LinkFactory = (h) => {
    const rec = { h, open: true, sent: [] as ClientMsg[] };
    links.push(rec);
    const n = links.length;
    const l: Link = {
      get isOpen() { return rec.open; },
      sendJson: (m) => {
        rec.sent.push(m);
        if (m.t !== 'start') return;
        const p = plan(n);
        if ('ready' in p) h.onMessage({ t: 'ready', v: 8, sessionId: 's1', simulated: true, resumed: false, providers: { stt: 'a', translate: 'b', tts: 'c' } });
        else {
          h.onMessage({ t: 'error', code: 'reconnecting', message: p.cause, fatal: false, ...(p.resetAt ? { resetAt: p.resetAt } : {}) });
          l.close();
        }
      },
      sendAudio: () => undefined,
      close: () => { if (!rec.open) return; rec.open = false; h.onClose(); },
    };
    setTimeout(() => { if (rec.open) h.onOpen(); }, 0);
    return l;
  };
  const audio: AudioIO = {
    requestPermission: async () => true, start: async () => undefined, stop: async () => undefined, playPcm: () => undefined, playEncoded: async () => undefined,
    queuedMs: () => 0, flush: () => undefined, setVolume: () => undefined, getRoute: async () => ({ output: 'bluetooth', outputName: '', inputs: [], inputId: '' }), setInput: async () => undefined,
  };
  const win = new EventTarget();
  const client = new TranslatorClient({ audio, link: factory, getToken: async () => 'tok', clearToken: async () => undefined, offline: o.offline ?? (() => false), events: { win, doc: null } });
  return { client, links, win, setPlan: (p: typeof plan) => { plan = p; }, last: () => links.at(-1)! };
}

const tv: SessionSettings = { ...DEFAULT_SETTINGS, mode: 'tv' };

beforeEach(() => { vi.useFakeTimers(); (globalThis as { localStorage?: unknown }).localStorage = new MemStorage(); });
afterEach(() => { vi.useRealTimers(); delete (globalThis as { localStorage?: unknown }).localStorage; });

describe('4.1.1 TranslatorClient continuity', () => {
  it('Live media (tv) never pauses after MAX_RECONNECTS: it keeps retrying with back-off capped at 30 s, one timer only', async () => {
    const r = rig();
    await r.client.start(tv); await vi.advanceTimersByTimeAsync(10);
    r.client.snapshot; // connected
    r.setPlan(() => ({ cause: 'unreachable' }));
    r.last().h.onClose(); // the connection drops
    // 30 minutes of failed attempts
    let maxGap = 0, prev = r.links.length, t = 0;
    for (let i = 0; i < 1800; i++) {
      await vi.advanceTimersByTimeAsync(1000); t += 1000;
      if (r.links.length > prev) { maxGap = Math.max(maxGap, t); t = 0; prev = r.links.length; }
      expect(vi.getTimerCount()).toBeLessThanOrEqual(2); // the retry timer (+ the notice timer): never competing loops
    }
    expect(r.client.snapshot.problem).toBeNull();
    expect(r.client.snapshot.phase).toBe('reconnecting');
    expect(r.links.length).toBeGreaterThan(50);
    expect(maxGap).toBeLessThanOrEqual(31_000);
    expect(r.client.snapshot.notice).toBe('unreachable');
  });

  it('before the first session a provider error, a 429 or an outage never becomes "no server"; a wrong address does', async () => {
    const r = rig();
    r.setPlan(() => ({ cause: 'provider' }));
    await r.client.start(tv);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(r.links.length).toBeGreaterThan(6);
    expect(r.client.snapshot.problem).toBeNull();
    expect(r.client.snapshot.notice).toBe('provider_trouble');
    await r.client.stop();
    const w = rig();
    w.setPlan(() => ({ cause: 'not_server' }));
    await w.client.start(tv);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(w.client.snapshot.problem).toBe('no_server');
    expect(w.client.snapshot.phase).toBe('off');
  });

  it('respects the server\'s Retry-After (resetAt) and does not hammer it', async () => {
    const r = rig();
    await r.client.start(tv); await vi.advanceTimersByTimeAsync(10);
    const until = Math.ceil((Date.now() + 60_000) / 1000);
    r.setPlan((n) => (n === 2 ? { cause: 'rate_limit', resetAt: until } : { ready: true }));
    r.last().h.onClose();
    await vi.advanceTimersByTimeAsync(1000); // attempt 2 answers "wait 60 s"
    expect(r.links.length).toBe(2);
    expect(r.client.snapshot.notice).toBe('rate_limited');
    await vi.advanceTimersByTimeAsync(55_000);
    expect(r.links.length).toBe(2); // nothing before the time the server asked for
    r.win.dispatchEvent(new Event('online')); await vi.advanceTimersByTimeAsync(10);
    expect(r.links.length).toBe(2); // not even when the network event fires
    await vi.advanceTimersByTimeAsync(6000);
    expect(r.links.length).toBe(3);
    expect(r.client.snapshot.phase).toBe('listening');
    expect(r.client.snapshot.notice).toBe('resumed');
  });

  it('the network coming back retries at once instead of waiting out the back-off; nothing is cleared', async () => {
    let offline = false;
    const r = rig({ offline: () => offline });
    await r.client.start(tv); await vi.advanceTimersByTimeAsync(10);
    r.last().h.onMessage({ t: 'tr', id: 1, srcLang: 'en', tgtLang: 'km', src: 'hello', text: 'សួស្តី', done: true });
    offline = true;
    r.setPlan(() => ({ cause: 'offline' }));
    r.last().h.onClose();
    expect(r.client.snapshot.notice).toBe('offline');
    await vi.advanceTimersByTimeAsync(60_000); // back-off has grown
    const n = r.links.length;
    offline = false; r.setPlan(() => ({ ready: true }));
    r.win.dispatchEvent(new Event('online')); await vi.advanceTimersByTimeAsync(10);
    expect(r.links.length).toBe(n + 1);
    expect(r.client.snapshot.phase).toBe('listening');
    expect(r.client.snapshot.lines.map((l) => l.text)).toEqual(['សួស្តី']); // the transcript is kept
    // the log has the interruption and the recovery, causes and times only
    const log = readNetLog();
    expect(log.some((e) => e.kind === 'down' && e.cause === 'offline')).toBe(true);
    expect(log.some((e) => e.kind === 'up' && typeof e.durMs === 'number')).toBe(true);
  });

  it('a dropped connection while the browser is online is "unreachable", never "offline"', async () => {
    const r = rig({ offline: () => false });
    await r.client.start(tv); await vi.advanceTimersByTimeAsync(10);
    r.setPlan(() => ({ ready: true }));
    r.last().h.onClose(); // no cause given: the link just dropped
    expect(r.client.snapshot.notice).toBe('unreachable');
    expect(orbState(r.client.snapshot, 'idle')).toBe('reconnecting');
  });

  it('microphone sessions keep the 3.3 rule: they pause after about 2½ minutes of failures', async () => {
    const r = rig();
    await r.client.start({ ...DEFAULT_SETTINGS, mode: 'meeting' }); await vi.advanceTimersByTimeAsync(10);
    r.setPlan(() => ({ cause: 'unreachable' }));
    r.last().h.onClose();
    await vi.advanceTimersByTimeAsync(10 * 60_000);
    expect(r.client.snapshot.problem).toBe('offline_paused');
  });

  it('recognition interrupted inside a working connection: the cause at once, the time when known, then "resumed" once', async () => {
    const r = rig();
    await r.client.start(tv); await vi.advanceTimersByTimeAsync(10);
    const at = Math.ceil(Date.now() / 1000) + 600;
    r.last().h.onMessage({ t: 'error', code: 'provider_unavailable', message: 'provider', fatal: false, resetAt: at });
    expect(r.client.snapshot.notice).toBe('provider_trouble');
    expect(r.client.snapshot.waitUntil).toBe(at * 1000);
    const text = noticeText(r.client.snapshot, strings.en)!;
    expect(text).toContain('not answering');
    expect(text).toMatch(/Continues at about \d\d:\d\d/);
    expect(noticeText(r.client.snapshot, strings.km)).toContain('សេវាបកប្រែឥតគិតថ្លៃ');
    r.last().h.onMessage({ t: 'error', code: 'reconnecting', message: 'resumed', fatal: false });
    expect(r.client.snapshot.notice).toBe('resumed');
    expect(readNetLog().filter((e) => e.kind === 'up')).toHaveLength(1);
  });

  it('the interruption log is a ring buffer of 40 entries with causes, codes and times only', () => {
    clearNetLog();
    for (let i = 0; i < 55; i++) recordNet({ at: i, kind: 'down', cause: 'server', status: 500, code: 'http_500', ...({ token: 'SECRET-TOKEN', text: 'transcript' } as object) });
    const log = readNetLog();
    expect(log).toHaveLength(40);
    expect(log[0]!.at).toBe(15);
    const raw = (globalThis as unknown as { localStorage: MemStorage }).localStorage.getItem(NETLOG_KEY)!;
    expect(raw).not.toContain('SECRET-TOKEN');
    expect(raw).not.toContain('transcript');
  });
});
