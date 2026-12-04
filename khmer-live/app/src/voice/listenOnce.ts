import { encodeWav, floatToPcm16, toMono } from '../tools/audio';

/**
 * Record one short phrase (voice command or a travel question) after the user's tap.
 * The microphone is opened for at most `maxMs` and closed as soon as the phrase ends (silence
 * after speech) or the user cancels; the audio stays in memory only and is returned as WAV.
 */
export async function listenOnce(opts: { maxMs?: number; silenceMs?: number; signal?: AbortSignal; onLevel?: (l: number) => void } = {}): Promise<Uint8Array | null> {
  const maxMs = opts.maxMs ?? 5000, silenceMs = opts.silenceMs ?? 900;
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 } });
  const ctx = new AudioContext();
  try {
    const src = ctx.createMediaStreamSource(stream);
    const proc = ctx.createScriptProcessor(4096, 1, 1);
    const chunks: Float32Array[] = [];
    let heard = false, quietSince = 0;
    const started = Date.now();
    await new Promise<void>((resolve) => {
      const finish = () => { proc.disconnect(); src.disconnect(); resolve(); };
      opts.signal?.addEventListener('abort', finish, { once: true });
      proc.onaudioprocess = (e) => {
        const d = new Float32Array(e.inputBuffer.getChannelData(0));
        chunks.push(d);
        let sum = 0; for (const v of d) sum += v * v;
        const level = Math.sqrt(sum / d.length);
        opts.onLevel?.(level);
        const now = Date.now();
        if (level > 0.02) { heard = true; quietSince = 0; } else if (heard && !quietSince) quietSince = now;
        if (now - started > maxMs || (heard && quietSince && now - quietSince > silenceMs) || (!heard && now - started > 4000)) finish();
      };
      src.connect(proc); proc.connect(ctx.destination);
    });
    if (opts.signal?.aborted || !heard) return null;
    const total = chunks.reduce((n, c) => n + c.length, 0);
    const all = new Float32Array(total); let o = 0;
    for (const c of chunks) { all.set(c, o); o += c.length; }
    return encodeWav(floatToPcm16(toMono([all], ctx.sampleRate)));
  } finally {
    stream.getTracks().forEach((t) => t.stop());
    void ctx.close();
  }
}
