import type { Snapshot } from '../engine/TranslatorClient';
import type { OrbState } from './Orb';

// Pure helpers shared by the live screens (4.1): no React, so they are unit-tested directly.

/** Map what the engine reports to what the orb shows. Nothing is shown that did not happen. */
export function orbState(snap: Snapshot, voice: 'speaking' | 'generating' | 'idle'): OrbState {
  if (snap.problem) return 'error';
  if (snap.phase !== 'off' && snap.phase !== 'paused') {
    // 4.1: a temporary limit being waited out and a connection being restored have their own calm looks
    if (snap.notice === 'rate_limited') return 'waiting';
    if (snap.notice === 'offline' || snap.notice === 'reconnecting_live' || snap.notice === 'reconnecting_stt') return 'reconnecting';
  }
  switch (snap.phase) {
    case 'off': return 'idle';
    case 'paused': return 'paused';
    case 'reconnecting': case 'connecting': return 'reconnecting';
    case 'translating': return voice === 'speaking' ? 'speaking' : 'translating';
    case 'listening':
      if (voice === 'speaking') return 'speaking';
      if (voice === 'generating') return 'generating';
      return snap.liveSrc && !snap.lang ? 'detecting' : 'listening';
  }
}

export function formatElapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  const p2 = (n: number) => String(n).padStart(2, '0');
  return h ? `${h}:${p2(m)}:${p2(sec)}` : `${p2(m)}:${p2(sec)}`;
}
