/**
 * A small always-on-top window with the latest Khmer subtitle and pause / stop (3.5), for desktop Chrome
 * and Edge, which offer Document Picture-in-Picture. Where the browser has no such window, `canMiniPlayer()`
 * is false and nothing is shown. Plain DOM on purpose: the window is another document.
 * Not run on a real desktop browser window in the build environment (headless Chromium only).
 *
 * 3.9: optional original words above the Khmer line, three text sizes (A− / A+), Khmer line breaking (lang="km",
 * balanced lines) and the newest words kept in view. The two choices are remembered in this browser only.
 */
type PipApi = { requestWindow(o: { width: number; height: number }): Promise<Window>; window: Window | null };
const api = (): PipApi | null => (typeof window !== 'undefined' ? ((window as unknown as { documentPictureInPicture?: PipApi }).documentPictureInPicture ?? null) : null);

export const canMiniPlayer = (): boolean => !!api();

export interface MiniState {
  text: string; state: string; paused: boolean; running: boolean; dark: boolean;
  /** 3.9: the original words of the same line ('' = none) */
  source?: string;
  labels: { pause: string; resume: string; stop: string; smaller?: string; larger?: string; original?: string };
}
export type MiniSize = 's' | 'm' | 'l';
export const MINI_SIZES: MiniSize[] = ['s', 'm', 'l'];
const PX: Record<MiniSize, number> = { s: 15, m: 18, l: 24 };
/** next size for A− (dir -1) or A+ (dir 1), clamped */
export const stepSize = (cur: MiniSize, dir: -1 | 1): MiniSize => MINI_SIZES[Math.max(0, Math.min(MINI_SIZES.length - 1, MINI_SIZES.indexOf(cur) + dir))]!;
const store = (): Storage | null => { try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; } };
const prefs = { size: (): MiniSize => { const v = store()?.getItem('kl_pip_size'); return v === 's' || v === 'l' ? v : 'm'; }, dual: (): boolean => store()?.getItem('kl_pip_dual') === '1' };
let last: MiniState | null = null;
export interface MiniActions { pause(): void; resume(): void; stop(): void }

let win: Window | null = null;
let actions: MiniActions | null = null;

/** Must be called from a click (the browser requires a user gesture). */
export async function openMiniPlayer(a: MiniActions, s: MiniState): Promise<boolean> {
  const p = api(); if (!p) return false;
  actions = a;
  if (!win || win.closed) {
    try { win = await p.requestWindow({ width: 420, height: 230 }); } catch { return false; }
    const d = win.document;
    d.body.innerHTML = '<div id="h"><span id="s"></span><button id="o" class="sm"></button><button id="m" class="sm">A−</button><button id="l" class="sm">A+</button></div>'
      + '<div id="w"><div id="src"></div><div id="t" lang="km"></div></div><div id="b"><button id="p"></button><button id="x"></button></div>';
    const st = d.createElement('style');
    st.textContent = 'body{margin:0;padding:12px;font:15px/1.5 "Noto Sans Khmer",system-ui,sans-serif;display:flex;flex-direction:column;gap:8px;height:100vh;box-sizing:border-box}'
      + '#h{display:flex;align-items:center;gap:6px}#s{flex:1;font-size:12px;opacity:.7}'
      + '#w{flex:1;overflow:hidden;display:flex;flex-direction:column;justify-content:flex-end;gap:2px}'
      + '#src{font-size:.8em;opacity:.75;text-wrap:balance}#t{font-weight:600;line-height:1.7;text-wrap:balance;overflow-wrap:anywhere}#b{display:flex;gap:8px}'
      + 'button{flex:1;min-height:40px;border-radius:999px;border:1px solid currentColor;background:transparent;color:inherit;font:inherit;cursor:pointer}'
      + 'button.sm{flex:none;min-height:32px;min-width:40px;padding:0 10px;font-size:13px}';
    d.head.appendChild(st);
    d.getElementById('p')!.addEventListener('click', () => { const paused = d.body.dataset.paused === '1'; if (paused) actions?.resume(); else actions?.pause(); });
    d.getElementById('x')!.addEventListener('click', () => actions?.stop());
    const size = (dir: -1 | 1) => { store()?.setItem('kl_pip_size', stepSize(prefs.size(), dir)); if (last) updateMiniPlayer(last); };
    d.getElementById('m')!.addEventListener('click', () => size(-1));
    d.getElementById('l')!.addEventListener('click', () => size(1));
    d.getElementById('o')!.addEventListener('click', () => { store()?.setItem('kl_pip_dual', prefs.dual() ? '0' : '1'); if (last) updateMiniPlayer(last); });
    win.addEventListener('pagehide', () => { win = null; });
  }
  updateMiniPlayer(s);
  return true;
}

export function updateMiniPlayer(s: MiniState): void {
  last = s;
  if (!win || win.closed) return;
  const d = win.document;
  d.body.style.background = s.dark ? '#0F1113' : '#F6F7F9';
  d.body.style.color = s.dark ? '#F5F5F5' : '#111111';
  d.body.dataset.paused = s.paused ? '1' : '0';
  d.getElementById('s')!.textContent = s.state;
  d.getElementById('t')!.textContent = s.text;
  const size = prefs.size(), dual = prefs.dual();
  (d.getElementById('w') as HTMLElement).style.fontSize = `${PX[size]}px`;
  const src = d.getElementById('src') as HTMLElement;
  src.textContent = dual ? s.source ?? '' : '';
  src.style.display = dual && s.source ? '' : 'none';
  const o = d.getElementById('o')!;
  o.textContent = s.labels.original ?? 'Original';
  o.setAttribute('aria-pressed', dual ? 'true' : 'false');
  o.style.opacity = dual ? '1' : '.55';
  d.getElementById('m')!.setAttribute('aria-label', s.labels.smaller ?? 'Smaller text');
  d.getElementById('l')!.setAttribute('aria-label', s.labels.larger ?? 'Larger text');
  d.getElementById('p')!.textContent = s.paused ? s.labels.resume : s.labels.pause;
  d.getElementById('x')!.textContent = s.labels.stop;
  if (!s.running) closeMiniPlayer();
}

export function closeMiniPlayer(): void { try { win?.close(); } catch { /* already closed */ } win = null; }
