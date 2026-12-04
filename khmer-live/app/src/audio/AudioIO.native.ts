import { Platform } from 'react-native';
import {
  AudioContext, AudioManager, AudioRecorder, RecordingNotificationManager, decodeAudioData,
  type AudioBufferQueueSourceNode, type GainNode,
} from 'react-native-audio-api';
import { levelVoice, voiceOut } from './loudness';
import { Framer, Resampler, floatToInt16, int16ToFloat } from './pcm';
import type { AudioCallbacks, AudioDevice, AudioIO, OutputKind, RouteInfo } from './types';

/**
 * Native audio (iOS + Android) on react-native-audio-api.
 *
 * Routing goal: record with the PHONE's microphone (it has to hear a television across the room)
 * while the Khmer voice plays in AirPods / Galaxy Buds / any Bluetooth headphones.
 *
 *  iOS     category playAndRecord with `allowBluetoothA2DP` and WITHOUT `allowBluetoothHFP`:
 *          A2DP is output-only, so the input stays on the built-in microphone and the headphones
 *          keep their high-quality profile. No voice-processing (it would switch AirPods to the
 *          low-quality hands-free profile and move the microphone into them).
 *  Android the library would otherwise prefer a Bluetooth (SCO) microphone, so the built-in
 *          microphone is pinned with setInputDevice and re-pinned whenever the route changes.
 *
 * None of this can be tested without a physical device: see TESTING_REPORT.md.
 */
const MIC_RATE = 16000;
const FRAME = 1600; // 100 ms
const OUT_RATE = 24000;

const isBuiltInMic = (d: AudioDevice) => /MicrophoneBuiltIn|Built-in Mic/i.test(d.kind);
const BT = /Bluetooth|BLE/i;
const WIRED = /Headphones|Headset|Wired|USB/i;

class NativeAudioIO implements AudioIO {
  private cb: AudioCallbacks | null = null;
  private recorder: AudioRecorder | null = null;
  private ctx: AudioContext | null = null;
  private queue: AudioBufferQueueSourceNode | null = null;
  private gain: GainNode | null = null;
  private volume = 1;
  private playEnd = 0; // wall-clock ms at which queued speech ends
  private chosenInput = '';
  private subs: { remove(): void }[] = [];
  private running = false;

  async requestPermission(): Promise<boolean> {
    const mic = await AudioManager.requestRecordingPermissions();
    if (Platform.OS === 'android') await AudioManager.requestNotificationPermissions().catch(() => undefined);
    return mic === 'Granted';
  }

  async start(cb: AudioCallbacks, opts: { title: string; text: string }): Promise<void> {
    this.cb = cb;
    AudioManager.setSystemOptions({
      ios: {
        category: 'playAndRecord',
        mode: 'default',
        // defaultToSpeaker: without headphones use the loudspeaker, not the tiny earpiece.
        // mixWithOthers: lets listening resume by itself after a phone call while the screen is locked.
        options: ['allowBluetoothA2DP', 'defaultToSpeaker', 'mixWithOthers'],
      },
    });
    await AudioManager.setAudioSessionActivity(true);
    AudioManager.observeAudioInterruptions(true);
    this.subs.push(
      AudioManager.addSystemEventListener('routeChange', () => { void this.onRouteChange(); }) ?? { remove() {} },
      AudioManager.addSystemEventListener('interruption', (e) => {
        cb.onInterruption(e.type === 'began');
        if (e.type === 'ended') void this.afterInterruption();
      }) ?? { remove() {} },
    );
    await this.pinInput();

    // playback graph: queue -> gain -> output
    this.ctx = new AudioContext({ sampleRate: OUT_RATE });
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 1;
    this.gain.connect(this.ctx.destination);
    this.newQueue();

    // Android keeps the microphone alive in the background only through a foreground service,
    // which exists while this notification is shown. It must be started while the app is visible.
    await RecordingNotificationManager.show({ title: opts.title, contentText: opts.text }).catch(() => undefined);

    await this.startRecorder();
    this.running = true;
    cb.onRoute(await this.getRoute());
  }

  private async startRecorder(): Promise<void> {
    const cb = this.cb!;
    // Raw capture on purpose: far-field TV speech survives better without call-style processing.
    const rec = new AudioRecorder({ androidInputPreset: 'voiceRecognition', iosVoiceProcessing: false });
    const framer = new Framer(FRAME, (f) => cb.onFrame(f));
    let resampler: Resampler | null = null;
    let rate = 0;
    rec.onAudioReady({ sampleRate: MIC_RATE, bufferLength: FRAME, channelCount: 1 }, ({ buffer, numFrames }) => {
      // The device may ignore the requested rate; convert whatever arrives to 16 kHz.
      if (buffer.sampleRate !== rate) { rate = buffer.sampleRate; resampler = rate === MIC_RATE ? null : new Resampler(rate, MIC_RATE); }
      const data = buffer.getChannelData(0).subarray(0, numFrames);
      framer.push(floatToInt16(resampler ? resampler.process(data) : data));
    });
    rec.onError(({ message }) => cb.onError(message));
    const r = await rec.start();
    if (r.status === 'error') throw new Error(r.message);
    this.recorder = rec;
  }

  private newQueue(): void {
    if (!this.ctx || !this.gain) return;
    const q = this.ctx.createBufferQueueSource();
    q.connect(this.gain);
    q.start();
    this.queue = q;
  }

  private async afterInterruption(): Promise<void> {
    if (!this.running) return;
    try {
      await AudioManager.setAudioSessionActivity(true);
      await this.recorder?.stop().catch(() => undefined);
      await this.startRecorder();
      await this.ctx?.resume();
    } catch (e) {
      this.cb?.onError(String((e as Error).message ?? e));
    }
  }

  private async pinInput(): Promise<void> {
    try {
      const info = await AudioManager.getDevicesInfo();
      const inputs = info.availableInputs.map((d) => ({ id: d.id, name: d.name, kind: d.category }));
      const wanted = inputs.find((d) => d.id === this.chosenInput) ?? inputs.find(isBuiltInMic);
      if (wanted) await AudioManager.setInputDevice(wanted.id);
    } catch { /* keep the system default */ }
  }

  private async onRouteChange(): Promise<void> {
    await this.pinInput(); // the selection is forgotten when a device appears or disappears
    this.cb?.onRoute(await this.getRoute());
  }

  async getRoute(): Promise<RouteInfo> {
    const info = await AudioManager.getDevicesInfo();
    const inputs = info.availableInputs.map((d) => ({ id: d.id, name: d.name, kind: d.category }));
    // iOS reports the live route. Android does not, but it sends media to Bluetooth, then wired, then speaker.
    const outs = info.currentOutputs.length ? info.currentOutputs : info.availableOutputs;
    const bt = outs.find((d) => BT.test(d.category) && !/SCO|HFP/i.test(d.category)) ?? outs.find((d) => BT.test(d.category));
    const wired = outs.find((d) => WIRED.test(d.category) && !BT.test(d.category));
    const output: OutputKind = bt ? 'bluetooth' : wired ? 'wired' : outs.length ? 'speaker' : 'unknown';
    const current = info.currentInputs[0]?.id ?? inputs.find(isBuiltInMic)?.id ?? '';
    return { output, outputName: (bt ?? wired)?.name ?? '', inputs, inputId: this.chosenInput || current };
  }

  async setInput(id: string): Promise<void> {
    this.chosenInput = id;
    await this.pinInput();
    this.cb?.onRoute(await this.getRoute());
  }

  playPcm(pcm: Int16Array, sampleRate: number): void {
    if (!this.ctx || !this.queue || !pcm.length) return;
    const x = levelVoice(int16ToFloat(pcm), sampleRate, { fresh: this.playEnd <= Date.now() }); // 3.5.1: normalise, boost, limit
    if (!x.length) return;
    const buf = this.ctx.createBuffer(1, x.length, sampleRate);
    buf.copyToChannel(new Float32Array(x), 0);
    this.queue.enqueueBuffer(buf);
    this.playEnd = Math.max(Date.now(), this.playEnd) + (x.length / sampleRate) * 1000;
  }

  async playEncoded(bytes: ArrayBuffer): Promise<void> {
    if (!this.ctx || !this.queue) return;
    const buf = await decodeAudioData(bytes, OUT_RATE);
    buf.copyToChannel(new Float32Array(levelVoice(buf.getChannelData(0), buf.sampleRate, { whole: true })), 0); // 3.5.1
    this.queue?.enqueueBuffer(buf);
    this.playEnd = Math.max(Date.now(), this.playEnd) + buf.duration * 1000;
  }

  queuedMs(): number { return Math.max(0, this.playEnd - Date.now()); }

  flush(): void {
    try { this.queue?.clearBuffers(); } catch { /* nothing queued */ }
    this.playEnd = 0;
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1.5, v));
    voiceOut.volume = this.volume; // PCM voices: applied with the boost in audio/loudness.ts
    if (this.gain) this.gain.gain.value = 1;
  }

  async stop(): Promise<void> {
    this.running = false;
    for (const s of this.subs.splice(0)) s.remove();
    await this.recorder?.stop().catch(() => undefined);
    this.recorder = null;
    try { this.queue?.stop(); } catch { /* already stopped */ }
    this.queue = null;
    await this.ctx?.close().catch(() => undefined);
    this.ctx = null; this.gain = null; this.playEnd = 0;
    await RecordingNotificationManager.hide().catch(() => undefined);
    await AudioManager.setAudioSessionActivity(false).catch(() => undefined);
  }
}

export function createAudioIO(_opts?: { synthetic?: boolean }): AudioIO { return new NativeAudioIO(); }
export const canShareTab = (): boolean => false;
