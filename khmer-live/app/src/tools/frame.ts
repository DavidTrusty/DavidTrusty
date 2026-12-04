/**
 * Pure image maths for camera / image translation (no DOM, testable in Node):
 *  - downscale size for upload,
 *  - zoom and crop rectangles,
 *  - a tiny grayscale fingerprint of a frame and the "live" gate that decides when a frame is worth
 *    sending (stable for about a second AND meaningfully different from the last one sent, never
 *    more often than every 2.5 s, and capped per minute).
 */

export interface Size { w: number; h: number }
export interface Rect { x: number; y: number; w: number; h: number }

/** Largest size ≤ `max` on the long side, keeping the aspect ratio. Never enlarges. */
export function fitWithin(w: number, h: number, max = 1600): Size & { scale: number } {
  if (w <= 0 || h <= 0) return { w: 0, h: 0, scale: 1 };
  const scale = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * scale)), h: Math.max(1, Math.round(h * scale)), scale };
}

/** Source rectangle seen through a digital zoom (≥ 1) centred at (cx, cy) in 0..1, kept inside the frame. */
export function zoomRect(w: number, h: number, zoom: number, cx = 0.5, cy = 0.5): Rect {
  const z = Math.max(1, zoom);
  const rw = w / z, rh = h / z;
  const x = Math.min(Math.max(0, cx * w - rw / 2), w - rw);
  const y = Math.min(Math.max(0, cy * h - rh / 2), h - rh);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(rw), h: Math.round(rh) };
}

/**
 * A crop rectangle given in 0..1 of the displayed image (from a drag, any direction) → pixels of an
 * image of size w×h, clamped, at least `minPx` on each side. A too-small drag means "whole image".
 */
export function cropToPixels(a: { x: number; y: number }, b: { x: number; y: number }, w: number, h: number, minPx = 24): Rect {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  const x0 = Math.min(c(a.x), c(b.x)) * w, x1 = Math.max(c(a.x), c(b.x)) * w;
  const y0 = Math.min(c(a.y), c(b.y)) * h, y1 = Math.max(c(a.y), c(b.y)) * h;
  if (x1 - x0 < minPx || y1 - y0 < minPx) return { x: 0, y: 0, w, h };
  return { x: Math.round(x0), y: Math.round(y0), w: Math.round(x1 - x0), h: Math.round(y1 - y0) };
}

/** Combine a crop inside a zoomed view: both rects are in pixels, `inner` relative to `outer`'s scale 0..1. */
export function subRect(outer: Rect, inner01: { x: number; y: number; w: number; h: number }): Rect {
  return { x: Math.round(outer.x + inner01.x * outer.w), y: Math.round(outer.y + inner01.y * outer.h), w: Math.max(1, Math.round(inner01.w * outer.w)), h: Math.max(1, Math.round(inner01.h * outer.h)) };
}

// ---- fingerprint ---------------------------------------------------------------------------------

export const FP_SIZE = 32;

/**
 * 32×32 grayscale fingerprint of an RGBA frame (box average per cell). Brightness is normalised
 * (mean shifted to 128) so a small exposure change does not look like a new scene.
 */
export function fingerprint(rgba: ArrayLike<number>, w: number, h: number, size = FP_SIZE): Uint8Array {
  const sum = new Float64Array(size * size), cnt = new Uint32Array(size * size);
  for (let y = 0; y < h; y++) {
    const cy = Math.min(size - 1, Math.floor((y * size) / h));
    for (let x = 0; x < w; x++) {
      const cx = Math.min(size - 1, Math.floor((x * size) / w));
      const i = (y * w + x) * 4;
      // Rec. 601 luma
      sum[cy * size + cx]! += 0.299 * rgba[i]! + 0.587 * rgba[i + 1]! + 0.114 * rgba[i + 2]!;
      cnt[cy * size + cx]!++;
    }
  }
  const g = new Float64Array(size * size);
  let mean = 0;
  for (let k = 0; k < g.length; k++) { g[k] = cnt[k] ? sum[k]! / cnt[k]! : 0; mean += g[k]!; }
  mean /= g.length;
  const out = new Uint8Array(size * size);
  for (let k = 0; k < g.length; k++) out[k] = Math.max(0, Math.min(255, Math.round(g[k]! - mean + 128)));
  return out;
}

/** Mean absolute difference of two fingerprints, 0 (same) … 255. */
export function fpDistance(a: Uint8Array, b: Uint8Array): number {
  if (a.length !== b.length || !a.length) return 255;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += Math.abs(a[i]! - b[i]!);
  return d / a.length;
}

export interface LiveOptions {
  /** the frame must not change for this long before it is sent */
  stableMs: number;
  /** at least this long between two sends */
  minIntervalMs: number;
  /** distance under which two consecutive samples count as "the same" (camera held still) */
  stillThreshold: number;
  /** distance from the last SENT frame needed to count as something new */
  newThreshold: number;
  /** requests per rolling minute */
  maxPerMinute: number;
}

export const LIVE_DEFAULTS: LiveOptions = { stableMs: 1000, minIntervalMs: 2500, stillThreshold: 6, newThreshold: 14, maxPerMinute: 6 };

export type LiveDecision = 'send' | 'moving' | 'unchanged' | 'wait' | 'capped';

/**
 * Decides, for each sampled frame (sample every ~250–500 ms locally; that costs nothing), whether
 * to send it. A 'send' answer is counted immediately.
 */
export class LiveGate {
  private prev: Uint8Array | null = null;
  private stillSince = 0;
  private lastSent: Uint8Array | null = null;
  private lastSentAt = -Infinity;
  private sends: number[] = [];
  readonly opts: LiveOptions;

  constructor(opts: Partial<LiveOptions> = {}) { this.opts = { ...LIVE_DEFAULTS, ...opts }; }

  offer(fp: Uint8Array, now: number): LiveDecision {
    const o = this.opts;
    if (!this.prev || fpDistance(this.prev, fp) > o.stillThreshold) this.stillSince = now;
    this.prev = fp;
    if (now - this.stillSince < o.stableMs) return 'moving';
    if (this.lastSent && fpDistance(this.lastSent, fp) < o.newThreshold) return 'unchanged';
    if (now - this.lastSentAt < o.minIntervalMs) return 'wait';
    if (this.sentInLastMinute(now) >= o.maxPerMinute) return 'capped';
    this.lastSent = fp;
    this.lastSentAt = now;
    this.sends.push(now);
    return 'send';
  }

  sentInLastMinute(now: number): number {
    this.sends = this.sends.filter((t) => t > now - 60_000);
    return this.sends.length;
  }

  reset(): void { this.prev = null; this.lastSent = null; this.lastSentAt = -Infinity; this.stillSince = 0; }
}

/** Approximate decoded size in bytes of a base64 data URL (for the 4 MB check before sending). */
export function dataUrlBytes(url: string): number {
  const i = url.indexOf(',');
  const b64 = i >= 0 ? url.slice(i + 1) : url;
  const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}
