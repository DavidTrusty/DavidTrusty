import { Framer, Resampler, floatToInt16, int16ToFloat } from './pcm';
import type { AudioCallbacks, AudioDevice, AudioIO, OutputKind, RouteInfo } from './types';

/**
 * Browser implementation (the PWA). Standard Web Audio + getUserMedia.
 *
 * What a web page can NOT do (see docs/BROWSER_LIMITS.md):
 *  - choose where sound plays on iPhone/Android, or even know whether headphones are connected;
 *  - keep the microphone when the screen locks or the app goes to the background;
 *  - on iPhone, use the phone's own microphone while AirPods play: once the microphone is on, iOS
 *    switches AirPods to their call mode and listens through the AirPods' microphone.
 * So the user tells the app whether they are wearing headphones (`setOutputHint`), the screen is
 * kept awake, and capture is restarted automatically when the page becomes visible again.
 */
const MIC_RATE = 16000;
const HEADPHONE_WORDS = /airpods|buds|bluetooth|headphone|headset|earphone|earbud|hands-?free/i;

type AudioSessionNav = Navigator & { audioSession?: { type: string } };

class WebAudioIO implements AudioIO {
  private ctx: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: ScriptProcessorNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private gain: GainNode | null = null;
  private nextTime = 0;
  private sources = new Set<AudioBufferSourceNode>();
  private volume = 1;
  private cb: AudioCallbacks | null = null;
  private inputId = '';
  private hint: OutputKind | null = null;
  private running = false;
  private reopening = false;

  /**
   * Must be called directly inside the tap on Start: browsers (Safari above all) only allow audio
   * to start during a user gesture, and the gesture is lost after the first `await`.
   */
  prime(): void {
    try {
      const nav = navigator as AudioSessionNav;
      // iOS: tell the system this page both listens and plays, so playback is not treated as a ringtone
      if (nav.audioSession) nav.audioSession.type = 'play-and-record';
    } catch { /* not supported */ }
    if (!this.ctx || this.ctx.state === 'closed') {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new Ctor({ latencyHint: 'interactive' });
    }
    void this.ctx.resume();
  }

  async requestPermission(): Promise<boolean> {
    if (!navigator.mediaDevices?.getUserMedia) return false;
    try {
      // keep this stream: on iPhone every new getUserMedia call can ask the user again
      this.stream ??= await this.getStream();
      return true;
    } catch { return false; }
  }

  private getStream(): Promise<MediaStream> {
    return navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        // Echo cancellation is tuned for a voice close to the phone and treats a distant television
        // as noise, so it stays off; our own voice is kept out of the microphone by other means.
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: true, // a television across the room is quiet: let the device raise it
        ...(this.inputId ? { deviceId: { exact: this.inputId } } : {}),
      },
      video: false,
    });
  }

  async start(cb: AudioCallbacks): Promise<void> {
    this.cb = cb;
    this.prime();
    const ctx = this.ctx!;
    this.gain = ctx.createGain();
    this.gain.gain.value = this.volume;
    this.gain.connect(ctx.destination);
    this.stream ??= await this.getStream();
    this.wire();
    this.running = true;
    navigator.mediaDevices.addEventListener?.('devicechange', this.onDevices);
    document.addEventListener('visibilitychange', this.onVisible);
    cb.onRoute(await this.getRoute());
  }

  private wire(): void {
    const ctx = this.ctx!, cb = this.cb!, stream = this.stream!;
    this.node?.disconnect(); this.source?.disconnect();
    const src = ctx.createMediaStreamSource(stream);
    const resampler = new Resampler(ctx.sampleRate, MIC_RATE);
    const framer = new Framer(1600, (f) => cb.onFrame(f));
    // ScriptProcessor is old but is the one capture path that behaves the same in every mobile browser.
    const node = ctx.createScriptProcessor(4096, 1, 1);
    node.onaudioprocess = (e) => framer.push(floatToInt16(resampler.process(e.inputBuffer.getChannelData(0))));
    const mute = ctx.createGain();
    mute.gain.value = 0; // the processor must be connected to run, but the microphone must not be heard
    src.connect(node); node.connect(mute); mute.connect(ctx.destination);
    this.node = node; this.source = src;
    // The system can take the microphone away (phone call, another app, screen lock).
    for (const t of stream.getAudioTracks()) t.onended = () => { void this.reopen(); };
  }

  /** Get the microphone back after the system took it. */
  private async reopen(): Promise<void> {
    if (!this.running || this.reopening) return;
    if (document.visibilityState !== 'visible') return; // will run when the page is visible again
    this.reopening = true;
    try {
      this.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
      this.stream = await this.getStream();
      await this.ctx?.resume();
      this.wire();
      this.cb?.onInterruption(false);
    } catch {
      this.cb?.onError('microphone lost');
    } finally { this.reopening = false; }
  }

  private onVisible = () => {
    if (document.visibilityState !== 'visible' || !this.running) { if (this.running) this.cb?.onInterruption(true); return; }
    const dead = !this.stream || this.stream.getAudioTracks().every((t) => t.readyState !== 'live' || t.muted);
    if (dead) void this.reopen();
    else void this.ctx?.resume();
  };

  private onDevices = () => { void this.getRoute().then((r) => this.cb?.onRoute(r)); };

  playPcm(pcm: Int16Array, sampleRate: number): void {
    if (!this.ctx || !this.gain || !pcm.length) return;
    const buf = this.ctx.createBuffer(1, pcm.length, sampleRate);
    buf.getChannelData(0).set(int16ToFloat(pcm));
    this.schedule(buf);
  }

  async playEncoded(bytes: ArrayBuffer): Promise<void> {
    if (!this.ctx) return;
    this.schedule(await this.ctx.decodeAudioData(bytes.slice(0)));
  }

  private schedule(buf: AudioBuffer): void {
    const ctx = this.ctx!;
    if (ctx.state !== 'running') void ctx.resume();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(this.gain!);
    const at = Math.max(ctx.currentTime + 0.03, this.nextTime);
    src.start(at);
    this.nextTime = at + buf.duration;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  queuedMs(): number { return this.ctx ? Math.max(0, (this.nextTime - this.ctx.currentTime) * 1000) : 0; }

  flush(): void {
    for (const s of this.sources) { try { s.stop(); } catch { /* not started */ } }
    this.sources.clear();
    this.nextTime = 0;
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1.5, v));
    if (this.gain) this.gain.gain.value = this.volume;
  }

  /** The browser cannot tell us where sound comes out, so the user can. */
  setOutputHint(kind: OutputKind): void {
    this.hint = kind;
    void this.getRoute().then((r) => this.cb?.onRoute(r));
  }

  async getRoute(): Promise<RouteInfo> {
    let inputs: AudioDevice[] = [];
    let guess: OutputKind = 'unknown';
    let name = '';
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      inputs = devices.filter((d) => d.kind === 'audioinput' && d.deviceId && d.label).map((d) => ({ id: d.deviceId, name: d.label, kind: 'web' }));
      // Best effort: some browsers reveal a connected headset through device names.
      const hp = devices.find((d) => d.label && HEADPHONE_WORDS.test(d.label) && !/speakerphone/i.test(d.label));
      if (hp) { guess = /bluetooth|airpods|buds/i.test(hp.label) ? 'bluetooth' : 'wired'; name = hp.label.replace(/\s*\(.*\)\s*$/, ''); }
    } catch { /* not allowed yet */ }
    const output = this.hint ?? guess;
    return { output, outputName: output === guess ? name : '', inputs, inputId: this.inputId };
  }

  async setInput(id: string): Promise<void> {
    this.inputId = id;
    if (!this.running) { this.stream?.getTracks().forEach((t) => t.stop()); this.stream = null; return; }
    await this.reopenNow();
  }

  private async reopenNow(): Promise<void> {
    this.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    try { this.stream = await this.getStream(); this.wire(); }
    catch { this.inputId = ''; this.stream = await this.getStream(); this.wire(); }
    this.cb?.onRoute(await this.getRoute());
  }

  async stop(): Promise<void> {
    this.running = false;
    navigator.mediaDevices.removeEventListener?.('devicechange', this.onDevices);
    document.removeEventListener('visibilitychange', this.onVisible);
    this.flush();
    this.node?.disconnect(); this.node = null;
    this.source?.disconnect(); this.source = null;
    this.stream?.getTracks().forEach((t) => { t.onended = null; t.stop(); });
    this.stream = null;
    this.gain?.disconnect(); this.gain = null;
    await this.ctx?.suspend().catch(() => undefined);
    try {
      // iOS keeps the quiet "phone call" sound mode after recording unless the session is reset
      const nav = navigator as AudioSessionNav;
      if (nav.audioSession) { nav.audioSession.type = 'playback'; nav.audioSession.type = 'auto'; }
    } catch { /* not supported */ }
  }
}

export function createAudioIO(): AudioIO { return new WebAudioIO(); }
