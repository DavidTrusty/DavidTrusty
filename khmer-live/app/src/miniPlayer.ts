/**
 * A small always-on-top window with the latest Khmer subtitle and pause / stop (3.5), for desktop Chrome
 * and Edge, which offer Document Picture-in-Picture. Where the browser has no such window, `canMiniPlayer()`
 * is false and nothing is shown. Plain DOM on purpose: the window is another document.
 * Not run on a real desktop browser window in the build environment (headless Chromium only).
 */
type PipApi = { requestWindow(o: { width: number; height: number }): Promise<Window>; window: Window | null };
const api = (): PipApi | null => (typeof window !== 'undefined' ? ((window as unknown as { documentPictureInPicture?: PipApi }).documentPictureInPicture ?? null) : null);

export const canMiniPlayer = (): boolean => !!api();

export interface MiniState { text: string; state: string; paused: boolean; running: boolean; dark: boolean; labels: { pause: string; resume: string; stop: string } }
export interface MiniActions { pause(): void; resume(): void; stop(): void }

let win: Window | null = null;
let actions: MiniActions | null = null;

/** Must be called from a click (the browser requires a user gesture). */
export async function openMiniPlayer(a: MiniActions, s: MiniState): Promise<boolean> {
  const p = api(); if (!p) return false;
  actions = a;
  if (!win || win.closed) {
    try { win = await p.requestWindow({ width: 380, height: 200 }); } catch { return false; }
    const d = win.document;
    d.body.innerHTML = '<div id="s"></div><div id="t"></div><div id="b"><button id="p"></button><button id="x"></button></div>';
    const st = d.createElement('style');
    st.textContent = 'body{margin:0;padding:12px;font:15px/1.5 "Noto Sans Khmer",system-ui,sans-serif;display:flex;flex-direction:column;gap:8px;height:100vh;box-sizing:border-box}'
      + '#s{font-size:12px;opacity:.7}#t{flex:1;overflow:hidden;font-size:18px;font-weight:600;line-height:1.7}#b{display:flex;gap:8px}'
      + 'button{flex:1;min-height:40px;border-radius:999px;border:1px solid currentColor;background:transparent;color:inherit;font:inherit;cursor:pointer}';
    d.head.appendChild(st);
    d.getElementById('p')!.addEventListener('click', () => { const paused = d.body.dataset.paused === '1'; if (paused) actions?.resume(); else actions?.pause(); });
    d.getElementById('x')!.addEventListener('click', () => actions?.stop());
    win.addEventListener('pagehide', () => { win = null; });
  }
  updateMiniPlayer(s);
  return true;
}

export function updateMiniPlayer(s: MiniState): void {
  if (!win || win.closed) return;
  const d = win.document;
  d.body.style.background = s.dark ? '#0F1113' : '#F6F7F9';
  d.body.style.color = s.dark ? '#F5F5F5' : '#111111';
  d.body.dataset.paused = s.paused ? '1' : '0';
  d.getElementById('s')!.textContent = s.state;
  d.getElementById('t')!.textContent = s.text;
  d.getElementById('p')!.textContent = s.paused ? s.labels.resume : s.labels.pause;
  d.getElementById('x')!.textContent = s.labels.stop;
  if (!s.running) closeMiniPlayer();
}

export function closeMiniPlayer(): void { try { win?.close(); } catch { /* already closed */ } win = null; }
