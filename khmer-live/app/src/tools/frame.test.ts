import { describe, expect, it } from 'vitest';
import { cropToPixels, dataUrlBytes, fingerprint, fitWithin, fpDistance, LiveGate, subRect, zoomRect } from './frame';

/** An RGBA frame filled by a function of (x, y) → gray level. */
function frame(w: number, h: number, f: (x: number, y: number) => number): Uint8Array {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const v = f(x, y); const i = (y * w + x) * 4; d[i] = d[i + 1] = d[i + 2] = v; d[i + 3] = 255; }
  return d;
}
const fp = (f: (x: number, y: number) => number) => fingerprint(frame(64, 64, f), 64, 64);
const textA = fp((x, y) => ((y >> 3) % 2 && x % 7 < 4 ? 20 : 230));
const textB = fp((x, y) => ((x >> 3) % 2 && y % 5 < 2 ? 20 : 230));
const textC = fp((x, y) => (x < 32 ? 30 : 220));

describe('downscale and crop maths', () => {
  it('fits within 1600 px on the long side, keeps the ratio, never enlarges', () => {
    expect(fitWithin(4032, 3024)).toEqual({ w: 1600, h: 1200, scale: 1600 / 4032 });
    expect(fitWithin(1080, 2400)).toMatchObject({ w: 720, h: 1600 });
    expect(fitWithin(800, 600)).toEqual({ w: 800, h: 600, scale: 1 });
    expect(fitWithin(0, 100)).toMatchObject({ w: 0, h: 0 });
    expect(fitWithin(5000, 3, 1600)).toMatchObject({ w: 1600, h: 1 });
  });

  it('digital zoom crops the centre and stays inside the frame', () => {
    expect(zoomRect(1920, 1080, 1)).toEqual({ x: 0, y: 0, w: 1920, h: 1080 });
    expect(zoomRect(1920, 1080, 2)).toEqual({ x: 480, y: 270, w: 960, h: 540 });
    expect(zoomRect(1000, 1000, 4, 0, 1)).toEqual({ x: 0, y: 750, w: 250, h: 250 });
    expect(zoomRect(1000, 1000, 0.5)).toEqual({ x: 0, y: 0, w: 1000, h: 1000 });
  });

  it('crop drag → pixels in any direction, clamped; a tiny drag means the whole picture', () => {
    expect(cropToPixels({ x: 0.75, y: 0.5 }, { x: 0.25, y: 0.1 }, 1000, 800)).toEqual({ x: 250, y: 80, w: 500, h: 320 });
    expect(cropToPixels({ x: -1, y: -1 }, { x: 2, y: 0.5 }, 1000, 800)).toEqual({ x: 0, y: 0, w: 1000, h: 400 });
    expect(cropToPixels({ x: 0.5, y: 0.5 }, { x: 0.51, y: 0.51 }, 1000, 800)).toEqual({ x: 0, y: 0, w: 1000, h: 800 });
    expect(subRect({ x: 100, y: 100, w: 200, h: 100 }, { x: 0.5, y: 0.5, w: 0.5, h: 0.5 })).toEqual({ x: 200, y: 150, w: 100, h: 50 });
  });

  it('estimates the decoded size of a data URL', () => {
    expect(dataUrlBytes('data:image/png;base64,' + btoa('abcd'))).toBe(4);
    expect(dataUrlBytes('data:image/png;base64,' + btoa('abcde'))).toBe(5);
  });
});

describe('frame fingerprint', () => {
  it('is 32×32, identical for identical frames, and ignores a uniform brightness change', () => {
    expect(textA).toHaveLength(1024);
    expect(fpDistance(textA, fp((x, y) => ((y >> 3) % 2 && x % 7 < 4 ? 20 : 230)))).toBe(0);
    const brighter = fp((x, y) => ((y >> 3) % 2 && x % 7 < 4 ? 40 : 250));
    expect(fpDistance(textA, brighter)).toBeLessThan(3);
  });

  it('a different page is far away; a little sensor noise is close', () => {
    expect(fpDistance(textA, textB)).toBeGreaterThan(20);
    let seed = 1;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    const noisy = fp((x, y) => Math.max(0, Math.min(255, ((y >> 3) % 2 && x % 7 < 4 ? 20 : 230) + (rnd() - 0.5) * 20)));
    expect(fpDistance(textA, noisy)).toBeLessThan(4);
    expect(fpDistance(textA, new Uint8Array(10))).toBe(255);
  });
});

describe('live gate', () => {
  it('sends only after the picture is stable for ~1 s', () => {
    const g = new LiveGate();
    expect(g.offer(textA, 0)).toBe('moving');
    expect(g.offer(textA, 500)).toBe('moving');
    expect(g.offer(textA, 1000)).toBe('send');
  });

  it('movement restarts the stability timer', () => {
    const g = new LiveGate();
    g.offer(textA, 0);
    expect(g.offer(textB, 900)).toBe('moving'); // camera moved
    expect(g.offer(textB, 1500)).toBe('moving');
    expect(g.offer(textB, 1900)).toBe('send');
  });

  it('does not resend the same scene, and waits ≥ 2.5 s between sends of new scenes', () => {
    const g = new LiveGate();
    g.offer(textA, 0);
    expect(g.offer(textA, 1000)).toBe('send');
    expect(g.offer(textA, 5000)).toBe('unchanged');
    expect(g.offer(textA, 60_000)).toBe('unchanged');
    const g2 = new LiveGate({ stableMs: 0 });
    expect(g2.offer(textA, 0)).toBe('send');
    expect(g2.offer(textB, 100)).toBe('wait'); // a new scene, but too soon
    expect(g2.offer(textB, 2500)).toBe('send');
  });

  it('caps requests per rolling minute and counts them', () => {
    const g = new LiveGate({ stableMs: 0, minIntervalMs: 0, maxPerMinute: 3 });
    const scenes = [textA, textB, textC, textA, textB];
    const out = scenes.map((s, i) => g.offer(s, i * 1000));
    expect(out).toEqual(['send', 'send', 'send', 'capped', 'capped']);
    expect(g.sentInLastMinute(4000)).toBe(3);
    expect(g.offer(textA, 61_500)).toBe('send'); // the first send left the window
    expect(g.sentInLastMinute(61_500)).toBe(2); // 2000 ms and 61 500 ms
  });
});
