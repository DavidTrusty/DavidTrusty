import { isConfidential, type ClientMsg, type ServerMsg } from '../core/protocol';
import type { LiveStop } from '../live/session';
import type { Link, LinkFactory, LinkHandlers } from './link';
import { beginRun, endRun, liveStats } from './liveStats';

export type EngineChoice = 'standard' | 'gemini';

export interface EngineLinkOptions {
  standard: LinkFactory;
  /** builds the Gemini Live link; `onStop` is how it says "I cannot continue" */
  gemini: (onStop: (why: LiveStop, resetAt: number, detail: string) => void) => LinkFactory;
  want: () => EngineChoice;
}

/**
 * Two engines behind one Link (3.5).
 *  - Gemini Live is used only when the user chose it AND the session is public media (tv, not confidential);
 *    everything else is the Standard engine, untouched.
 *  - When Gemini Live cannot continue (allowance used up, not set up, unreachable) the session carries on
 *    with Standard and the listener is told why (`engine_fallback`). Standard only receives sound heard
 *    after the switch, and its subtitle numbers continue after Gemini's, so nothing is translated, shown
 *    or spoken twice. Nothing paid is ever selected here: Standard applies its own free-only rules.
 *  - After a fallback the session stays on Standard until the user presses Start again.
 */
export function engineLink(o: EngineLinkOptions): LinkFactory {
  let fellBack = false;
  /** highest subtitle number given so far in this session, and the highest that came from Gemini Live */
  let maxId = 0, geminiMax = 0;
  return (h) => {
    let inner: Link | null = null;
    let open = true;
    let startMsg: Extract<ClientMsg, { t: 'start' }> | null = null;
    let idOffset = 0; let engine: EngineChoice = 'standard';
    const shift = (m: ServerMsg): ServerMsg => {
      if (m.t === 'ready') { liveStats.providers = m.providers; }
      if ((m.t === 'tr' || m.t === 'skip')) { const id = m.id + idOffset; maxId = Math.max(maxId, id); if (engine === 'gemini') geminiMax = maxId; if (m.t === 'tr' && m.done && liveStats.run) liveStats.run.lines++; return { ...m, id }; }
      return m;
    };
    const handlers = (): LinkHandlers => {
      const mine: LinkHandlers = {
        onOpen: () => { if (open && inner && inner === ref.link && startMsg) inner.sendJson(startMsg); },
        onMessage: (m) => { if (open && inner === ref.link) h.onMessage(shift(m)); },
        onAudio: (hd, p) => { if (open && inner === ref.link) { maxId = Math.max(maxId, hd.id + idOffset); h.onAudio({ ...hd, id: hd.id + idOffset }, p); } },
        onClose: () => { if (open && inner === ref.link) { open = false; endRun(); h.onClose(); } },
      };
      const ref: { link: Link | null } = { link: null };
      (mine as LinkHandlers & { ref: typeof ref }).ref = ref;
      return mine;
    };
    const use = (factory: LinkFactory, e: EngineChoice) => {
      engine = e;
      // numbers never collide: Gemini continues after everything shown; Standard after Gemini's lines (alone, it keeps its own numbering)
      idOffset = e === 'gemini' ? maxId : geminiMax;
      const hs = handlers();
      const link = factory(hs);
      (hs as LinkHandlers & { ref: { link: Link | null } }).ref.link = link;
      inner = link;
      liveStats.active = e;
      beginRun(e, Date.now());
    };
    const fallback = (why: LiveStop, resetAt: number, detail: string) => {
      if (!open || !startMsg) return;
      fellBack = true;
      const old = inner; inner = null;
      try { old?.close(); } catch { /* already closed */ }
      liveStats.fallbacks.push({ at: Date.now(), from: 'gemini', to: 'standard', reason: why + (detail ? ': ' + detail.slice(0, 80) : '') });
      if (liveStats.fallbacks.length > 20) liveStats.fallbacks.shift();
      geminiMax = maxId; // Standard numbers its sentences from 1: continue after Gemini's
      h.onMessage({ t: 'error', code: 'engine_fallback', message: why, fatal: false, resetAt: resetAt || undefined });
      const { resume: _r, ...fresh } = startMsg;
      startMsg = fresh;
      use(o.standard, 'standard');
      if (liveStats.run) liveStats.run.fallback = why;
    };
    const link: Link = {
      get isOpen() { return open; },
      sendJson: (m) => {
        if (!open) return;
        if (m.t === 'start') {
          if (!m.resume) { fellBack = false; maxId = 0; geminiMax = 0; } // a new Start by the user: try the chosen engine again
          startMsg = m;
          liveStats.selected = o.want();
          const gemini = o.want() === 'gemini' && !fellBack && m.mode === 'tv' && !isConfidential(m);
          use(gemini ? o.gemini(fallback) : o.standard, gemini ? 'gemini' : 'standard');
          return;
        }
        inner?.sendJson(m);
      },
      sendAudio: (pcm) => inner?.sendAudio(pcm),
      close: () => { if (!open) return; open = false; const i = inner; inner = null; try { i?.close(); } catch { /* closed */ } endRun(); h.onClose(); },
    };
    setTimeout(() => { if (open) h.onOpen(); }, 0);
    return link;
  };
}
