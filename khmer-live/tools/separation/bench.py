"""
Khmer Live 3.9 separation feasibility benchmark (desktop container CPU, NOT a phone).
Speech: eSpeak-NG (synthetic but real formant speech). Music: synthetic chords + melody + drums.
Metric: SI-SDR of the processed signal against the clean speech, vs the unprocessed mix.
"""
import json, os, resource, subprocess, sys, time, wave
import numpy as np
import onnxruntime as ort
import psutil
from scipy.signal import stft, istft, resample_poly, medfilt2d

HERE = os.path.dirname(os.path.abspath(__file__))
M = os.path.join(HERE, 'models')
rng = np.random.default_rng(7)
proc = psutil.Process()

def espeak(text, voice, sr_out):
    p = os.path.join(HERE, f'sp_{voice.replace("+", "_")}.wav')
    subprocess.run(['espeak-ng', '-v', voice, '-s', '150', '-w', p, text], check=True)
    with wave.open(p) as w:
        sr = w.getframerate(); x = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32) / 32768
    g = np.gcd(sr, sr_out)
    return resample_poly(x, sr_out // g, sr // g).astype(np.float32)

def music(n, sr, melody=True):
    t = np.arange(n) / sr
    out = np.zeros(n, np.float32)
    chords = [[110, 138.6, 164.8], [98, 123.5, 146.8], [130.8, 164.8, 196], [87.3, 110, 130.8]]
    seg = int(sr * 2.0)
    for i in range(0, n, seg):
        c = chords[(i // seg) % 4]
        sl = slice(i, min(n, i + seg))
        for f in c:
            for h in range(1, 7):  # rich harmonics, like strings / pads
                out[sl] += (0.12 / h) * np.sin(2 * np.pi * f * h * t[sl] + rng.uniform(0, 6))
    if melody:  # a melody line inside the voice range (the hard case: same band as dialogue)
        notes = [440, 494, 523, 587, 659, 587, 523, 494]
        nl = int(sr * 0.5)
        for k, i in enumerate(range(0, n, nl)):
            sl = slice(i, min(n, i + nl)); f = notes[k % len(notes)]
            env = np.minimum(1, np.arange(sl.stop - sl.start) / (0.02 * sr)) * np.exp(-np.arange(sl.stop - sl.start) / (0.4 * sr))
            for h in range(1, 5):
                out[sl] += (0.10 / h) * env * np.sin(2 * np.pi * f * h * t[sl])
    beat = int(sr * 0.5)
    for i in range(0, n, beat):  # kick + noise snare
        L = min(int(0.12 * sr), n - i); tt = np.arange(L) / sr
        out[i:i + L] += 0.5 * np.sin(2 * np.pi * (60 + 80 * np.exp(-tt * 30)) * tt) * np.exp(-tt * 25)
        j = i + beat // 2; L2 = min(int(0.08 * sr), n - j)
        if L2 > 0: out[j:j + L2] += 0.2 * rng.standard_normal(L2) * np.exp(-np.arange(L2) / (0.02 * sr))
    return out.astype(np.float32)

def rms(x): return float(np.sqrt(np.mean(x ** 2) + 1e-12))

def mix(speech, mus, snr_db):
    m = mus[:len(speech)]
    m = m * (rms(speech) / rms(m)) / (10 ** (snr_db / 20))
    return (speech + m).astype(np.float32)

def si_sdr(est, ref):
    n = min(len(est), len(ref)); est = est[:n] - est[:n].mean(); ref = ref[:n] - ref[:n].mean()
    a = np.dot(est, ref) / (np.dot(ref, ref) + 1e-12); s = a * ref; e = est - s
    return float(10 * np.log10((np.dot(s, s) + 1e-12) / (np.dot(e, e) + 1e-12)))

def timed(fn, *a):
    rss0 = proc.memory_info().rss
    c0 = time.process_time(); w0 = time.perf_counter()
    out = fn(*a)
    return out, time.perf_counter() - w0, time.process_time() - c0, (proc.memory_info().rss - rss0) / 1e6

# ---- methods -------------------------------------------------------------------------------------

def hpss(x, sr=16000):
    """median-filter harmonic/percussive separation: removes drums only (keeps harmonic music and voice)"""
    f, t, Z = stft(x, sr, nperseg=1024, noverlap=768)
    S = np.abs(Z)
    H = medfilt2d(S, (1, 17)); P = medfilt2d(S, (17, 1))
    mask = H ** 2 / (H ** 2 + P ** 2 + 1e-12)
    _, y = istft(Z * mask, sr, nperseg=1024, noverlap=768)
    return y[:len(x)].astype(np.float32)

def voiceband(x, sr=16000):
    """fixed 300-3400 Hz band emphasis (the simplest 'dialogue enhancer'; changes the tone, separates nothing)"""
    f, t, Z = stft(x, sr, nperseg=512, noverlap=384)
    g = np.where((f >= 300) & (f <= 3400), 1.0, 0.25)[:, None]
    _, y = istft(Z * g, sr, nperseg=512, noverlap=384)
    return y[:len(x)].astype(np.float32)

class Dtln:
    """DTLN (Westhausen & Meyer 2020, MIT): real-time speech enhancement, 32 ms block, 8 ms shift, 16 kHz"""
    def __init__(self, threads):
        o = ort.SessionOptions(); o.intra_op_num_threads = threads; o.inter_op_num_threads = 1
        self.m1 = ort.InferenceSession(os.path.join(M, 'dtln_model_1.onnx'), o, providers=['CPUExecutionProvider'])
        self.m2 = ort.InferenceSession(os.path.join(M, 'dtln_model_2.onnx'), o, providers=['CPUExecutionProvider'])
    def run(self, x):
        blk, sh = 512, 128
        s1 = np.zeros((1, 2, 128, 2), np.float32); s2 = np.zeros((1, 2, 128, 2), np.float32)
        inb = np.zeros(blk, np.float32); outb = np.zeros(blk, np.float32); out = np.zeros(len(x) + blk, np.float32)
        n1 = [i.name for i in self.m1.get_inputs()]; n2 = [i.name for i in self.m2.get_inputs()]
        per = []
        for i in range(0, len(x) - sh, sh):
            t0 = time.perf_counter()
            inb[:-sh] = inb[sh:]; inb[-sh:] = x[i:i + sh]
            F = np.fft.rfft(inb); mag = np.abs(F).astype(np.float32).reshape(1, 1, -1); ph = np.angle(F)
            mask, s1 = self.m1.run(None, {n1[0]: mag, n1[1]: s1})
            est = np.fft.irfft(mask.reshape(-1) * np.abs(F) * np.exp(1j * ph)).astype(np.float32).reshape(1, 1, -1)
            y, s2 = self.m2.run(None, {n2[0]: est, n2[1]: s2})
            outb[:-sh] = outb[sh:]; outb[-sh:] = 0; outb += y.reshape(-1)
            out[i:i + sh] = outb[:sh]
            per.append(time.perf_counter() - t0)
        return out[:len(x)], per

class Mdx:
    """UVR MDX-Net vocal models (ONNX): 44.1 kHz stereo spectrogram segments of 256 frames (~5.9 s)"""
    def __init__(self, name, n_fft, dim_f, threads):
        o = ort.SessionOptions(); o.intra_op_num_threads = threads
        self.s = ort.InferenceSession(os.path.join(M, name), o, providers=['CPUExecutionProvider'])
        self.n_fft, self.dim_f, self.hop, self.dim_t = n_fft, dim_f, 1024, 256
        self.win = np.hanning(n_fft + 1)[:-1].astype(np.float32)
    def _stft(self, x):
        pad = self.n_fft // 2; x = np.pad(x, pad, mode='reflect')
        frames = 1 + (len(x) - self.n_fft) // self.hop
        idx = np.arange(self.n_fft)[None, :] + self.hop * np.arange(frames)[:, None]
        return np.fft.rfft(x[idx] * self.win, axis=1).T  # (bins, frames)
    def _istft(self, Z, n):
        frames = Z.shape[1]; y = np.zeros(self.n_fft + self.hop * (frames - 1)); wsum = np.zeros_like(y)
        fr = np.fft.irfft(Z.T, n=self.n_fft, axis=1) * self.win
        for k in range(frames):
            y[k * self.hop:k * self.hop + self.n_fft] += fr[k]; wsum[k * self.hop:k * self.hop + self.n_fft] += self.win ** 2
        y = y / np.maximum(wsum, 1e-8); pad = self.n_fft // 2
        return y[pad:pad + n]
    def run(self, x44):
        seg = self.hop * (self.dim_t - 1)
        out = np.zeros(len(x44), np.float32); per = []
        for i in range(0, len(x44), seg):
            chunk = x44[i:i + seg]; n = len(chunk)
            chunk = np.pad(chunk, (0, seg - n))
            Z = self._stft(chunk)[:, :self.dim_t]
            if Z.shape[1] < self.dim_t: Z = np.pad(Z, ((0, 0), (0, self.dim_t - Z.shape[1])))
            zf = Z[:self.dim_f]
            inp = np.stack([zf.real, zf.imag, zf.real, zf.imag])[None].astype(np.float32)  # mono → L = R
            t0 = time.perf_counter()
            o = self.s.run(None, {'input': inp})[0][0]
            per.append(time.perf_counter() - t0)
            V = np.zeros_like(Z); V[:self.dim_f] = (o[0] + 1j * o[1] + o[2] + 1j * o[3]) / 2
            out[i:i + n] = self._istft(V, seg)[:n]
        return out, per

# ---- run -----------------------------------------------------------------------------------------

def main():
    text_en = 'Where were you last night? I waited for you at the station until the last train left. Please tell me the truth this time.'
    text_zh = '你昨天晚上去哪里了？我在车站等你等到最后一班车开走。这次请你告诉我实话。'
    voices = [('en-male', 'en+m3', text_en), ('en-female', 'en+f3', text_en), ('zh-male', 'cmn', text_zh), ('zh-female', 'cmn+f2', text_zh)]
    res = {'cpu': open('/proc/cpuinfo').read().split('model name')[1].split('\n')[0].strip(': '), 'cores': os.cpu_count(), 'runs': []}
    sizes = {f: os.path.getsize(os.path.join(M, f)) for f in os.listdir(M)}
    res['model_bytes'] = sizes
    dt1 = Dtln(1); kara = Mdx('UVR_MDXNET_KARA.onnx', 6144, 2048, 4); kim = Mdx('Kim_Vocal_2.onnx', 7680, 3072, 4)
    for name, v, text in voices:
        sp16 = espeak(text, v, 16000); sp44 = espeak(text, v, 44100)
        for snr in (0, -6):
            for mel in (False, True):
                m16 = mix(sp16, music(len(sp16), 16000, mel), snr)
                rng2 = np.random.default_rng(7)  # same music at 44.1 kHz
                m44 = mix(sp44, music(len(sp44), 44100, mel), snr)
                dur = len(sp16) / 16000
                row = {'speech': name, 'snr_db': snr, 'melody_in_voice_band': mel, 'seconds': round(dur, 2), 'mix_si_sdr': round(si_sdr(m16, sp16), 2)}
                y, wall, cpu, _ = timed(hpss, m16); row['hpss'] = {'si_sdr': round(si_sdr(y, sp16), 2), 'rtf_cpu': round(cpu / dur, 4)}
                y, wall, cpu, _ = timed(voiceband, m16); row['voiceband'] = {'si_sdr': round(si_sdr(y, sp16), 2), 'rtf_cpu': round(cpu / dur, 4)}
                (y, per), wall, cpu, _ = timed(dt1.run, m16)
                row['dtln_1thread'] = {'si_sdr': round(si_sdr(y[384:], sp16), 2), 'rtf_cpu': round(cpu / dur, 3), 'block_ms_median': round(1000 * float(np.median(per)), 3), 'block_ms_p99': round(1000 * float(np.percentile(per, 99)), 3), 'algorithmic_latency_ms': 32}
                for label, mdl in (('mdx_kara_4threads', kara), ('mdx_kim_vocal2_4threads', kim)):
                    (y, per), wall, cpu, _ = timed(mdl.run, m44)
                    ref = sp44
                    row[label] = {'si_sdr': round(si_sdr(y, ref), 2), 'mix_si_sdr_44k': round(si_sdr(m44, ref), 2), 'rtf_wall': round(wall / dur, 3), 'rtf_cpu': round(cpu / dur, 3),
                                  'segment_seconds': round(1024 * 255 / 44100, 2), 'inference_s_per_segment': round(float(np.median(per)), 3)}
                res['runs'].append(row)
                print(json.dumps(row), flush=True)
    res['peak_rss_mb'] = round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1)
    json.dump(res, open(os.path.join(HERE, 'results.json'), 'w'), indent=1)
    print('PEAK RSS MB', res['peak_rss_mb'])

if __name__ == '__main__':
    main()
