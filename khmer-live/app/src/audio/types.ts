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
/** Where the sound to translate comes from (browser only; the default is the microphone). */
export type AudioSource =
  | { kind: 'mic' }
  /** an audio or video file the user chose from their own device */
  | { kind: 'file'; file: Blob }
  /** desktop browsers: the sound of another browser tab, shared by the user */
  | { kind: 'tab' }
  /** desktop Chrome / Edge (3.5): the sound of the whole computer, shared with the screen-sharing dialog. Audio only: the picture is never read. */
  | { kind: 'system' };

/** Why a screen-sharing capture did not start (3.5). */
export type ShareFailure = 'cancelled' | 'no_audio' | 'unsupported';

/**
 * What the browser really gave us after the sharing dialog (3.5). `ownAudio` says whether this page's own
 * Khmer voice can come back into the capture:
 *  excluded      — whole-computer sound, and the browser REPORTS that it removes this tab's sound (restrictOwnAudio)
 *  not_captured  — another tab was shared: this page's sound is not part of it
 *  not_excluded  — whole-computer sound without that protection: the voice would be translated again, so the
 *                  app stops listening while it speaks (half-duplex) and says so
 */
export interface CaptureInfo {
  kind: AudioSource['kind'];
  /** displaySurface reported by the browser: 'monitor' | 'window' | 'browser' | '' */
  surface: string;
  ownAudio: 'excluded' | 'not_captured' | 'not_excluded' | 'n/a';
  /** does this browser know the restrictOwnAudio constraint at all */
  restrictSupported: boolean;
}

export interface AudioIO {
  /** Web only: choose the source before start(). */
  setSource?(src: AudioSource): void;
  /** Web only: must run synchronously inside the user's tap, before anything is awaited. */
  prime?(): void;
  /** Web only: the user says where the sound comes out, because the browser cannot know. */
  setOutputHint?(kind: OutputKind): void;
  /** false = the microphone could not be opened; `lastMicFailure` says why (it is NOT always a refusal). */
  requestPermission(): Promise<boolean>;
  /** Web only: why the last requestPermission() failed. */
  lastMicFailure?: 'denied' | 'busy' | 'missing' | 'other' | null;
  /** Web only (3.5): why the last screen-sharing capture failed; null when the source is not a shared one. */
  lastShareFailure?: ShareFailure | null;
  /** Web only (3.5): what is being captured; null before a capture exists. */
  captureInfo?(): CaptureInfo | null;
  start(cb: AudioCallbacks, opts: { title: string; text: string }): Promise<void>;
  stop(): Promise<void>;
  /** Queue translated speech for gapless playback. */
  playPcm(pcm: Int16Array, sampleRate: number): void;
  playEncoded(bytes: ArrayBuffer): Promise<void>;
  /** 4.1, web: level (0..1) of the translated voice playing now, from a passive meter; absent = not measurable. */
  outputLevel?(): number;
  /** ms of queued speech not yet heard. */
  queuedMs(): number;
  /** Drop everything queued (stop, or replay). */
  flush(): void;
  setVolume(v: number): void;
  getRoute(): Promise<RouteInfo>;
  /** '' = automatic (the phone's own microphone). */
  setInput(id: string): Promise<void>;
}
