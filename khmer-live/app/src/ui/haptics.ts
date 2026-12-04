import { Platform } from 'react-native';

/**
 * Subtle haptic feedback where the device supports it. On the web this uses the Vibration API,
 * which Android browsers honour and iPhones ignore. Can be switched off in Settings.
 */
let enabled = true;
export function setHaptics(on: boolean): void { enabled = on; }

export function tap(): void {
  if (!enabled) return;
  try {
    if (Platform.OS === 'web') {
      const nav = (globalThis as { navigator?: Navigator }).navigator;
      nav?.vibrate?.(8);
    }
  } catch { /* not supported */ }
}

/** A firmer pulse for start/stop of recording. */
export function pulse(): void {
  if (!enabled) return;
  try {
    if (Platform.OS === 'web') (globalThis as { navigator?: Navigator }).navigator?.vibrate?.([14, 40, 14]);
  } catch { /* not supported */ }
}
