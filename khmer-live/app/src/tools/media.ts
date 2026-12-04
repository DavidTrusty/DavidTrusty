import { fitWithin, type Rect } from './frame';
import { MAX_FILE_BYTES, RATE, toMono } from './audio';

/**
 * Browser-only helpers for the tools (canvas, image decoding, audio decoding). Kept out of the pure
 * modules so those stay testable in Node.
 */

export type Drawable = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement | ImageBitmap;

export function sizeOf(src: Drawable): { w: number; h: number } {
  if (typeof HTMLVideoElement !== 'undefined' && src instanceof HTMLVideoElement) return { w: src.videoWidth, h: src.videoHeight };
  if (typeof HTMLImageElement !== 'undefined' && src instanceof HTMLImageElement) return { w: src.naturalWidth, h: src.naturalHeight };
  return { w: (src as HTMLCanvasElement).width, h: (src as HTMLCanvasElement).height };
}

/** Copy a region of a source into a new canvas, downscaled to ≤ max px on the long side. */
export function drawRegion(src: Drawable, rect: Rect, max = 1600): HTMLCanvasElement {
  const t = fitWithin(rect.w, rect.h, max);
  const c = document.createElement('canvas');
  c.width = t.w; c.height = t.h;
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src as CanvasImageSource, rect.x, rect.y, rect.w, rect.h, 0, 0, t.w, t.h);
  return c;
}

/** JPEG data URL, quality ≈ 0.85, lowered if the result would exceed the server's 4 MB limit. */
export function toJpeg(c: HTMLCanvasElement, quality = 0.85): string {
  let q = quality, url = c.toDataURL('image/jpeg', q);
  while (url.length * 0.75 > 3.8 * 1024 * 1024 && q > 0.4) { q -= 0.15; url = c.toDataURL('image/jpeg', q); }
  return url;
}

/** Decode an image file (photo, screenshot) into something drawable. EXIF orientation is applied where supported. */
export async function loadImage(blob: Blob): Promise<Drawable> {
  if (typeof createImageBitmap === 'function') {
    try { return await createImageBitmap(blob, { imageOrientation: 'from-image' } as ImageBitmapOptions); } catch { /* fall back */ }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

/** 32×32 sampling canvas for the live-mode fingerprint. */
export function sampleRgba(src: Drawable, size = 64): { data: Uint8ClampedArray; w: number; h: number } | null {
  const { w, h } = sizeOf(src);
  if (!w || !h) return null;
  const c = document.createElement('canvas');
  c.width = size; c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true } as CanvasRenderingContext2DSettings)!;
  g.drawImage(src as CanvasImageSource, 0, 0, w, h, 0, 0, size, size);
  return { data: g.getImageData(0, 0, size, size).data, w: size, h: size };
}

export class DecodeError extends Error {
  constructor(public code: 'too_big' | 'too_long' | 'decode_failed') { super(code); }
}

/**
 * Decode an audio file with the browser's own decoder and return 16 kHz mono samples. The browser
 * resamples during decoding when the context runs at 16 kHz; otherwise we resample ourselves.
 * Throws DecodeError('decode_failed') when the browser cannot read the format (e.g. OGG/Opus on
 * older Safari).
 */
export async function decodeAudioFile(blob: Blob, maxSec: number): Promise<{ samples: Float32Array; duration: number }> {
  if (blob.size > MAX_FILE_BYTES) throw new DecodeError('too_big');
  const bytes = await blob.arrayBuffer();
  const W = globalThis as unknown as { OfflineAudioContext?: typeof OfflineAudioContext; webkitOfflineAudioContext?: typeof OfflineAudioContext; AudioContext?: typeof AudioContext };
  const decodeWith = async (ctx: BaseAudioContext): Promise<AudioBuffer> =>
    new Promise<AudioBuffer>((resolve, reject) => {
      // the callback form as well: older Safari does not return a promise
      const p = ctx.decodeAudioData(bytes.slice(0), resolve, reject) as Promise<AudioBuffer> | undefined;
      p?.then(resolve, reject);
    });
  let buf: AudioBuffer | null = null;
  const Offline = W.OfflineAudioContext ?? W.webkitOfflineAudioContext;
  try {
    if (Offline) buf = await decodeWith(new Offline(1, 1, RATE));
  } catch { buf = null; }
  if (!buf && W.AudioContext) {
    const ctx = new W.AudioContext();
    try { buf = await decodeWith(ctx); } catch { buf = null; } finally { void ctx.close?.(); }
  }
  if (!buf || !buf.length) throw new DecodeError('decode_failed');
  if (buf.duration > maxSec + 1) throw new DecodeError('too_long');
  const channels: Float32Array[] = [];
  for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c));
  return { samples: toMono(channels, buf.sampleRate, RATE), duration: buf.duration };
}
