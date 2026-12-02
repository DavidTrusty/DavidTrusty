export type OutputKind = 'bluetooth' | 'wired' | 'speaker' | 'unknown';

export interface AudioDevice { id: string; name: string; kind: string; }

export interface RouteInfo {
  output: OutputKind;
  /** e.g. "AirPods Pro" when the system tells us. */
  outputName: string;
  inputs: AudioDevice[];
  /** id of the microphone in use ('' = system default). */
  inputId: string;
}

export interface AudioCallbacks {
  /** 100 ms frames, PCM16 mono 16 kHz. */
  onFrame(pcm: Int16Array): void;
  onRoute(route: RouteInfo): void;
  /** The system took the audio away (phone call, Siri…) or gave it back. */
  onInterruption(began: boolean): void;
  onError(message: string): void;
}

/**
 * Everything the app needs from the device's audio system. Two implementations:
 * AudioIO.native.ts (react-native-audio-api: iOS + Android development builds) and
 * AudioIO.web.ts (browser preview).
 */
export interface AudioIO {
  /** Web only: must run synchronously inside the user's tap, before anything is awaited. */
  prime?(): void;
  /** Web only: the user says where the sound comes out, because the browser cannot know. */
  setOutputHint?(kind: OutputKind): void;
  /** false = the user refused the microphone. */
  requestPermission(): Promise<boolean>;
  start(cb: AudioCallbacks, opts: { title: string; text: string }): Promise<void>;
  stop(): Promise<void>;
  /** Queue translated speech for gapless playback. */
  playPcm(pcm: Int16Array, sampleRate: number): void;
  playEncoded(bytes: ArrayBuffer): Promise<void>;
  /** ms of queued speech not yet heard. */
  queuedMs(): number;
  /** Drop everything queued (stop, or replay). */
  flush(): void;
  setVolume(v: number): void;
  getRoute(): Promise<RouteInfo>;
  /** '' = automatic (the phone's own microphone). */
  setInput(id: string): Promise<void>;
}
