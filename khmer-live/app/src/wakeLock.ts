import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Platform } from 'react-native';

type Sentinel = { release(): Promise<void>; released: boolean; addEventListener(t: 'release', fn: () => void): void };
type WakeNav = Navigator & { wakeLock?: { request(type: 'screen'): Promise<Sentinel> } };

/**
 * Keeps the screen on while translating. In a browser the microphone stops when the screen locks,
 * so this is what makes long listening sessions possible. The browser drops the lock whenever the
 * page is hidden; it is taken again as soon as the page is visible.
 * Returns a function that lets the screen sleep again.
 */
export function keepScreenOn(): () => void {
  if (Platform.OS !== 'web') {
    void activateKeepAwakeAsync('khmer-live').catch(() => undefined);
    return () => { void deactivateKeepAwake('khmer-live').catch(() => undefined); };
  }
  const nav = navigator as WakeNav;
  if (!nav.wakeLock) return () => {};
  let sentinel: Sentinel | null = null;
  let wanted = true;
  const acquire = () => {
    if (!wanted || document.visibilityState !== 'visible' || (sentinel && !sentinel.released)) return;
    nav.wakeLock!.request('screen').then((s) => {
      if (!wanted) { void s.release(); return; }
      sentinel = s;
      s.addEventListener('release', () => { if (sentinel === s) sentinel = null; });
    }).catch(() => undefined); // refused (battery saver…): nothing more we can do
  };
  document.addEventListener('visibilitychange', acquire);
  acquire();
  return () => {
    wanted = false;
    document.removeEventListener('visibilitychange', acquire);
    void sentinel?.release().catch(() => undefined);
    sentinel = null;
  };
}

export function wakeLockSupported(): boolean {
  return Platform.OS !== 'web' || !!(navigator as WakeNav).wakeLock;
}
