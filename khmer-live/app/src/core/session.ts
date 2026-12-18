import { SOURCE_LANGS, langInfo, normLang } from './languages';
import { GLOSSARY_KEEP_CHARS, relevantGlossary } from './glossary';
import {
  DEFAULT_SETTINGS, PROTOCOL_VERSION, TTS_PCM_SAMPLE_RATE, isRegister,
  type AudioHeader, type ClientMsg, type EngineState, type ErrorCode, type Latency, type ServerMsg, type SessionSettings,
} from './protocol';
import type { Providers, SttStream } from './providers/types';

/** What one session consumed. Only counters — never audio or text. */
export interface Counters { sttSeconds: number; ttsChars: number; llmIn: number; llmOut: number; }
export const zeroCounters = (): Counters => ({ sttSeconds: 0, ttsChars: 0, llmIn: 0, llmOut: 0 });

/** Usage accounting + spending limits. Node: a JSON ledger on disk. PWA: reported to the PHP backend. */
export interface Meter {
  add(delta: Partial<Counters>): void;
  /** null = fine; otherwise the reason no more audio may be processed. */
  limitReached(): string | null;
  sessionUsd(c: Counters): number;
  dayUsd(): number;
  dayLimitUsd(): number;
  flush(): void;
}

export interface SessionConfig {
  /** Convert digits to Khmer number words in the text sent to the voice. */
  spellNumbers: boolean;
  maxSessionHours: number;
  /**
   * Translate each finished recognition result as ONE request instead of sentence by sentence.
   * Used with recording-based recognition on free tiers, where every request counts against a
   * daily allowance and the text arrives in complete chunks anyway.
   */
  wholeFinals?: boolean;
  /** 4.1.1: does the platform say there is no network at all? (browser: navigator.onLine === false). Only then is a failure "offline". */
  offline?: () => boolean;
}
import { khmerSpeakable } from './khmerNumbers';
import { classifyFailure, isTemporary, retryAfterMs } from './netCause';
import { boundedContext, cleanTranslation } from './prompt';
import { Segmenter, tokenize, type Unit } from './segmenter';
import { analyzeVoice, exprProsody, fixedVoice, isVoiceMatch, SpeakerTracker, type DubVoice } from './speaker';

export interface Transport {
  sendJson(msg: ServerMsg): void;
  sendAudio(header: AudioHeader, payload: Uint8Array): void;
  close(): void;
}

interface Pending { text: string; lang: string; endOfPhrase: boolean; cutAt: number; voice: DubVoice; analysisMs: number; }

interface TtsJob {
  id: number;
  lang: string;
  text: string;
  /** speed multiplier applied on top of the user's rate when the voice is behind */
  boost: number;
  /** 3.6: the Khmer voice of this sentence (fixed, or matched to the original speaker's sound) */
  voice: DubVoice;
  started: boolean;
  chunks: Uint8Array[];
  done: boolean;
  failed: boolean;
  skipped: boolean;
  seq: number;
  estMs: number;
  lat: Latency;
  cutAt: number;
  translatedAt: number;
  abort: AbortController;
}

/** What survives a dropped connection so the interpreter keeps its train of thought after reconnecting. */
export interface Memory { context: { src: string; tgt: string }[]; nextId: number; usage: Counters; startedAt: number; lastLang: string; partner: string; }

const CONTEXT_PAIRS = 6;
const TICK_MS = 250;
/** Provider error codes that end the session with their own explanation. */
/** 3.6.1: refusals that pass by themselves within minutes never end a session (they ended Live media after ~5 min). */
export { BRIEF_WAIT_MS, isTemporary } from './netCause';
const STOP_CODES: Record<string, ErrorCode> = { free_exhausted: 'free_exhausted', limit_reached: 'limit_reached', not_approved: 'not_approved', unauthorized: 'unauthorized' };
/** Start speeding the voice up once this much audio is waiting… */
const LAG_SOFT_MS = 2500;
/** …and (TV mode with catch-up on) drop the *audio* of the oldest sentences beyond this. Subtitles are never dropped. */
const LAG_HARD_MS = 14_000;
const MAX_BOOST = 0.3;
const TTS_PARALLEL = 2;
/** Rough speaking time of translated text before the real audio exists (ms per character at rate 1). */
const EST_MS_PER_CHAR = 65;

export class Session {
  readonly id: string;
  settings: SessionSettings = { ...DEFAULT_SETTINGS };
  private seg = new Segmenter();
  private stt: SttStream | null = null;
  private sttLangs = '';
  private sttRetry = 0;
  /** 4.1.1: an interruption of recognition was announced; announce the recovery once when text arrives again */
  private sttDown = false;
  private sttBuffer: Uint8Array[] = [];
  private sttTimer: ReturnType<typeof setTimeout> | undefined;
  private queue: Pending[] = [];
  // 3.6 Smart Dubbing: local, memory only, this session only
  private tracker = new SpeakerTracker('female');
  private dubBuf: Uint8Array[] = [];
  private dubBytes = 0;
  private dubVoice: DubVoice = fixedVoice('female');
  private dubMs = 0;
  private translating = false;
  private jobs: TtsJob[] = [];
  private ttsRunning = 0;
  private mem: Memory;
  private state: EngineState = 'idle';
  private paused = false;
  private closed = false;
  private tick: ReturnType<typeof setInterval>;
  private usageTimer: ReturnType<typeof setInterval>;
  private clientQueuedMs = 0;
  private clientReportAt = 0;
  private sentSinceReportMs = 0;
  private lastSrc = '';
  private lastSpeechAt = 0;
  private abortAll = new AbortController();
  /** bumped by "skip to live": translations of speech heard before it are shown but not spoken */
  private epoch = 0;
  private lastLag = -1;
  private lastLagAt = 0;
  /** recent source texts, to avoid translating a recogniser repeat twice */
  private recentSrc: { norm: string; at: number }[] = [];

  constructor(
    private cfg: SessionConfig,
    private providers: Providers,
    private ledger: Meter,
    private tx: Transport,
    private glossary: string,
    resume?: { id: string; mem: Memory },
    private now: () => number = Date.now,
  ) {
    this.id = resume?.id ?? newId();
    this.mem = resume?.mem ?? { context: [], nextId: 1, usage: zeroCounters(), startedAt: this.now(), lastLang: '', partner: '' };
    this.tick = setInterval(() => this.onTick(), TICK_MS);
    this.usageTimer = setInterval(() => this.sendUsage(), 15_000);
  }

  get memory(): Memory { return this.mem; }

  start(s: SessionSettings, resumed: boolean): void {
    this.applySettings(s);
    this.tx.sendJson({
      t: 'ready', v: PROTOCOL_VERSION, sessionId: this.id, simulated: this.providers.simulated, resumed,
      providers: { stt: this.providers.stt.name, translate: this.providers.translate.name, tts: this.providers.tts.name },
    });
    if (this.mem.lastLang) this.tx.sendJson({ t: 'lang', code: this.mem.lastLang });
    if (!this.checkLimits()) return;
    this.openStt();
    this.setState('listening');
    this.sendUsage();
  }

  onMessage(msg: ClientMsg): void {
    switch (msg.t) {
      case 'config': {
        const { t: _t, ...rest } = msg;
        this.applySettings({ ...this.settings, ...rest });
        break;
      }
      case 'silence':
        // The phone stopped sending because nobody is speaking. Feed a little silence so the
        // recogniser finalises the last phrase instead of waiting for audio that will not come.
        if (!this.paused) this.feed(new Uint8Array(32 * 900));
        break;
      case 'playback':
        this.clientQueuedMs = Math.max(0, Number(msg.queuedMs) || 0);
        this.clientReportAt = this.now();
        this.sentSinceReportMs = 0;
        break;
      case 'pause':
        this.paused = true;
        this.flushPhrase();
        this.setState('paused');
        break;
      case 'resume':
        this.paused = false;
        this.setState('listening');
        break;
      case 'skip_all':
        this.skipAll();
        break;
      case 'ping':
        this.tx.sendJson({ t: 'pong', ts: msg.ts });
        break;
      case 'stop':
        this.close();
        break;
      default:
        break;
    }
  }

  /** Microphone audio from the phone: PCM16LE mono 16 kHz. */
  onAudio(pcm: Uint8Array): void {
    if (this.closed || this.paused) return;
    if (pcm.length % 2) pcm = pcm.subarray(0, pcm.length - 1);
    if (pcm.length) this.feed(pcm);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.tick);
    clearInterval(this.usageTimer);
    clearTimeout(this.sttTimer);
    this.abortAll.abort();
    this.stt?.close();
    this.stt = null;
    this.ledger.flush();
    this.tx.close();
  }

  // ---------------------------------------------------------------- settings

  private applySettings(s: SessionSettings): void {
    const clean: SessionSettings = {
      mode: s.mode === 'meeting' || s.mode === 'conversation' ? s.mode : 'tv',
      register: isRegister(s.register) ? s.register : 'everyday',
      voice: s.voice === 'male' ? 'male' : 'female',
      voiceMatch: isVoiceMatch(s.voiceMatch) ? s.voiceMatch : undefined,
      rate: Math.min(1.5, Math.max(0.7, Number(s.rate) || 1)),
      partnerLang: s.partnerLang === 'auto' || langInfo(s.partnerLang ?? '') ? normLangOrAuto(s.partnerLang) : 'en',
      speak: s.speak !== false,
      catchUp: s.catchUp !== false,
      audioOut: s.audioOut === 'mp3' ? 'mp3' : 'pcm',
      spend: s.spend === 'automatic' || s.spend === 'premium' ? s.spend : 'free',
      direction: s.direction === 'km' || s.direction === 'partner' ? s.direction : 'auto',
      glossary: typeof s.glossary === 'string' ? s.glossary.slice(0, GLOSSARY_KEEP_CHARS) : '',
      confidential: s.confidential !== false,
    };
    const before = this.listenLanguages().join();
    this.settings = clean;
    this.tracker.setFallback(this.fixedGender());
    if (!this.matching()) { this.dubBuf = []; this.dubBytes = 0; this.dubVoice = fixedVoice(this.fixedGender()); }
    if (this.stt && this.listenLanguages().join() !== before) {
      // different candidate languages: restart the recogniser
      this.flushPhrase();
      this.stt.close();
      this.stt = null;
      this.openStt();
    }
  }

  private listenLanguages(): string[] {
    const s = this.settings;
    if (s.mode === 'conversation') {
      const partner = s.partnerLang !== 'auto' ? s.partnerLang : this.mem.partner;
      // the user took over: only one language can be spoken right now
      if (s.direction === 'km') return ['km'];
      if (s.direction === 'partner' && partner) return [partner];
      if (s.partnerLang !== 'auto') return ['km', s.partnerLang];
      // automatic: Khmer plus the nine most likely languages of the other person
      return ['km', ...SOURCE_LANGS.slice(0, 9).map((l) => l.code)];
    }
    return SOURCE_LANGS.map((l) => l.code);
  }

  // ---------------------------------------------------------------- speech recognition

  private openStt(): void {
    if (this.closed || this.stt) return;
    const langs = this.listenLanguages();
    this.sttLangs = langs.join();
    try {
      const mine: { s: SttStream | null } = { s: null };
      const live = () => !this.closed && this.stt === mine.s;
      mine.s = this.providers.stt.open(langs, {
        onPartial: (text, lang, stable) => { if (live()) { this.sttRecovered(); this.onPartial(text, normLang(lang), stable); } },
        onFinal: (text, lang, pcm, turn) => { if (live()) { this.sttRecovered(); this.onFinal(text, normLang(lang), pcm, turn); } },
        onError: (err, fatal) => { if (live()) this.onSttError(err, fatal); },
      });
      this.stt = mine.s;
      for (const b of this.sttBuffer.splice(0)) this.stt.write(b);
    } catch (e) {
      this.onSttError(e as Error, false);
    }
  }

  private onSttError(err: Error & { code?: string; resetAt?: number }, fatal: boolean): void {
    console.error(`[session ${this.id.slice(0, 8)}] stt error:`, err.message);
    this.stt?.close();
    this.stt = null;
    this.flushPhrase();
    if (fatal && isTemporary(err, this.now())) fatal = false;
    if (fatal) {
      this.tx.sendJson({ t: 'error', code: STOP_CODES[err.code ?? ''] ?? 'stt_failed', message: err.message || 'speech recognition is not available', fatal: true, resetAt: err.resetAt });
      this.close();
      return;
    }
    // transient: reopen with back-off; audio is buffered meanwhile (a few seconds at most)
    this.sttRetry++;
    // 4.1.1: say WHY at once (not only at the 3rd retry) and only once per interruption: a per-minute limit
    // (rate_limited, as in 3.6.1), or the cause (offline | unreachable | server | provider) in `message`.
    // Before, every failure ended up as "No internet" on the phone, even a provider's HTTP 500 while online.
    const cause = classifyFailure(err, { browserOffline: this.cfg.offline?.() ?? false }, this.now());
    const asked = retryAfterMs(err, this.now());
    if (!this.sttDown) {
      this.sttDown = true;
      if (cause === 'rate_limit') this.tx.sendJson({ t: 'error', code: 'rate_limited', message: 'the free services are busy for a moment', fatal: false, resetAt: err.resetAt });
      else this.tx.sendJson({ t: 'error', code: 'provider_unavailable', message: cause, fatal: false, ...(asked ? { resetAt: Math.ceil((this.now() + asked) / 1000) } : {}) });
    }
    // wait as long as the server asked (capped at a minute: a reopen costs nothing until audio is sent)
    const delay = Math.max(Math.min(8000, 300 * 2 ** Math.min(this.sttRetry, 5)), Math.min(60_000, asked ?? 0));
    clearTimeout(this.sttTimer);
    this.sttTimer = setTimeout(() => this.openStt(), delay);
  }

  /** 4.1.1: recognition works again after an announced interruption: say so once. */
  private sttRecovered(): void {
    this.sttRetry = 0;
    if (!this.sttDown) return;
    this.sttDown = false;
    this.tx.sendJson({ t: 'error', code: 'reconnecting', message: 'resumed', fatal: false });
  }

  private feed(pcm: Uint8Array): void {
    if (!this.checkLimits()) return;
    const seconds = pcm.length / 32000;
    this.mem.usage.sttSeconds += seconds;
    this.ledger.add({ sttSeconds: seconds });
    if (this.matching()) {
      // the last 12 s heard, for recognisers that do not hand the recording back with the text
      this.dubBuf.push(pcm); this.dubBytes += pcm.length;
      while (this.dubBytes > 32000 * 12 && this.dubBuf.length > 1) this.dubBytes -= this.dubBuf.shift()!.length;
    }
    if (this.stt) this.stt.write(pcm);
    else {
      this.sttBuffer.push(pcm);
      let total = this.sttBuffer.reduce((n, b) => n + b.length, 0);
      while (total > 32000 * 8 && this.sttBuffer.length) total -= this.sttBuffer.shift()!.length; // keep the last 8 s
    }
  }

  /** In TV and meeting mode anything recognised as Khmer is our own voice leaking from the speaker (or
   *  someone talking in the room) — never something to translate. */
  private isEcho(lang: string): boolean {
    return lang === 'km' && this.settings.mode !== 'conversation';
  }

  private noteLang(lang: string): void {
    if (lang === 'und') return;
    if (lang !== 'km') this.mem.partner = lang;
    if (lang !== this.mem.lastLang) {
      this.mem.lastLang = lang;
      this.tx.sendJson({ t: 'lang', code: lang });
    }
    // verb-final languages need whole sentences; fragments would force the interpreter to guess the verb
    this.seg.setOptions({ sentenceOnly: !!langInfo(lang)?.verbFinal });
  }

  private onPartial(text: string, lang: string, stable?: string): void {
    if (this.paused || this.isEcho(lang)) return;
    this.lastSpeechAt = this.now();
    this.noteLang(lang);
    if (text !== this.lastSrc) { this.lastSrc = text; this.tx.sendJson({ t: 'src', text: tail(text, 160), lang }); }
    const units = this.seg.partial(text, this.now(), stable);
    if (units.length) this.matchVoice();
    this.enqueue(units, lang);
  }

  /** The fixed voice of this session: the "Male" / "Female" choice of voice matching, else the saved voice. */
  private fixedGender(): 'male' | 'female' {
    const m = this.settings?.voiceMatch;
    return m === 'male' || m === 'female' ? m : this.settings?.voice === 'male' ? 'male' : 'female';
  }
  /** Smart Dubbing runs for Live media only (never meetings or conversations), and only when chosen. */
  private matching(): boolean {
    const m = this.settings?.voiceMatch;
    return this.settings?.mode === 'tv' && (m === 'auto' || m === 'original');
  }
  /**
   * 3.6: listen to how the speaker of the recording sounds and choose the Khmer voice for the sentences from it.
   * Local arithmetic on audio that is already here: no request, nothing kept after the session.
   */
  /** 3.9: recordings that were cut at a speaker change (Diagnostics; a count only) */
  private turnCuts = 0;

  private matchVoice(pcm?: Uint8Array, turn = false): void {
    if (!this.matching()) { this.dubVoice = fixedVoice(this.fixedGender()); this.dubMs = 0; return; }
    const audio = pcm ?? (this.dubBuf.length === 1 ? this.dubBuf[0]! : concat(this.dubBuf));
    this.dubBuf = []; this.dubBytes = 0;
    if (!pcm && audio.length < 32000 * 0.5) return; // too little new sound since the last decision: keep it
    const clock = typeof performance !== 'undefined' ? () => performance.now() : () => Date.now();
    const t0 = clock();
    if (turn) this.turnCuts++;
    this.dubVoice = this.tracker.observe(analyzeVoice(audio.byteOffset % 2 ? audio.slice() : audio), this.now(), turn);
    this.dubMs = Math.round((clock() - t0) * 10) / 10;
  }

  private onFinal(text: string, lang: string, pcm?: Uint8Array, turn = false): void {
    if (this.paused || this.isEcho(lang)) { this.seg.reset(); return; }
    this.noteLang(lang);
    this.matchVoice(pcm, turn);
    this.lastSrc = '';
    if (this.cfg.wholeFinals) {
      this.seg.reset();
      this.lastSpeechAt = this.now();
      this.enqueue([{ text: text.trim(), endOfPhrase: /[.!?。！？…។]["'”’»)\]]*$/.test(text.trim()) }], lang);
    } else this.enqueue(this.seg.final(text), lang);
  }

  private onTick(): void {
    if (this.closed) return;
    if (this.mem.lastLang && !this.paused) this.enqueue(this.seg.tick(this.now()), this.mem.lastLang);
    this.reportLag();
    const hours = (this.now() - this.mem.startedAt) / 3_600_000;
    if (hours > this.cfg.maxSessionHours) {
      this.tx.sendJson({ t: 'error', code: 'limit_reached', message: `session longer than ${this.cfg.maxSessionHours} hours`, fatal: true });
      this.close();
    }
  }

  /** Emit whatever the segmenter still holds (pause, recogniser restart). Nothing recognised is lost. */
  private flushPhrase(): void {
    if (this.lastSrc && this.mem.lastLang) this.enqueue(this.seg.final(this.lastSrc), this.mem.lastLang);
    else this.seg.reset();
    this.lastSrc = '';
  }

  private enqueue(units: Unit[], lang: string): void {
    for (const u of units) {
      if (!/[\p{L}\p{N}]/u.test(u.text)) continue;
      this.queue.push({ text: u.text, lang, endOfPhrase: u.endOfPhrase, cutAt: this.now(), voice: this.dubVoice, analysisMs: this.dubMs });
    }
    if (units.length) void this.pump();
  }

  // ---------------------------------------------------------------- translation

  private async pump(): Promise<void> {
    if (this.translating) return;
    this.translating = true;
    try {
      while (this.queue.length && !this.closed) {
        // If we are behind, translate several waiting units in one request: fewer round trips, better sentences.
        const first = this.queue.shift()!;
        let text = first.text, endOfPhrase = first.endOfPhrase;
        let tokens = tokenize(text).length;
        while (this.queue.length && this.queue[0]!.lang === first.lang && tokens < 60) {
          const next = this.queue.shift()!;
          text += (langInfo(first.lang)?.unspaced ? '' : ' ') + next.text;
          endOfPhrase = next.endOfPhrase;
          tokens = tokenize(text).length;
        }
        await this.translateUnit({ ...first, text, endOfPhrase });
      }
    } finally {
      this.translating = false;
      this.refreshState();
    }
  }

  private targetFor(srcLang: string): string {
    if (this.settings.mode === 'conversation' && srcLang === 'km') {
      return this.settings.partnerLang !== 'auto' ? this.settings.partnerLang : this.mem.partner || 'en';
    }
    return 'km';
  }

  /** The listener wants live again (new video, or the voice fell behind): drop what is waiting. Subtitles stay. */
  private skipAll(): void {
    this.epoch++;
    this.queue = [];
    for (const j of this.jobs) {
      j.skipped = true;
      j.abort.abort();
      this.tx.sendJson({ t: 'skip', id: j.id, reason: 'user' });
    }
    this.jobs = [];
    this.clientQueuedMs = 0;
    this.sentSinceReportMs = 0;
    this.clientReportAt = this.now();
    this.reportLag(true);
    this.refreshState();
  }

  /** Estimated delay of the voice behind the speech: audio still to hear + translations still to make. */
  private reportLag(force = false): void {
    const waiting = this.queue.reduce((n, q) => n + q.text.length * EST_MS_PER_CHAR, 0) / this.settings.rate;
    const ms = this.settings.speak ? Math.round((this.lagMs() + waiting) / 500) * 500 : 0;
    const t = this.now();
    if (force || (ms !== this.lastLag && (Math.abs(ms - this.lastLag) >= 1000 || t - this.lastLagAt >= 2000))) {
      this.lastLag = ms; this.lastLagAt = t;
      this.tx.sendJson({ t: 'lag', ms });
    }
  }

  /**
   * A long unit identical to one translated a few seconds ago is a streaming recogniser repeating
   * itself (a phrase re-finalised after a restart), not new speech. With recording-based recognition
   * every recording is new audio, so nothing is filtered there.
   */
  private isRepeat(text: string): boolean {
    if (this.cfg.wholeFinals) return false;
    const norm = text.toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim();
    const t = this.now();
    this.recentSrc = this.recentSrc.filter((r) => t - r.at < 6000);
    const dup = norm.length >= 12 && this.recentSrc.some((r) => r.norm === norm);
    this.recentSrc.push({ norm, at: t });
    if (this.recentSrc.length > 4) this.recentSrc.shift();
    return dup;
  }

  private async translateUnit(p: Pending): Promise<void> {
    if (this.isRepeat(p.text)) return;
    const epoch = this.epoch;
    const id = this.mem.nextId++;
    const tgtLang = this.targetFor(p.lang);
    const base = { t: 'tr' as const, id, srcLang: p.lang, tgtLang, src: p.text };
    if (this.settings.mode === 'tv' && this.settings.speak) {
      const st = this.tracker.stats, v = p.voice;
      this.tx.sendJson({ t: 'dub', id, auto: this.matching(), gender: v.gender, pitchPct: v.pitchPct, speaker: v.speaker, matched: v.matched, held: v.held,
        confidence: v.confidence, f0: this.matching() ? st.lastF0 : 0, reason: v.reason, analysisMs: p.analysisMs, speakers: st.speakers, switches: st.switches,
        turns: this.turnCuts, expr: this.matching() ? v.expr : '' });
    }
    this.setState('translating');
    const lat: Latency = { sttMs: this.lastSpeechAt ? Math.max(0, p.cutAt - this.lastSpeechAt) : undefined };
    let acc = '', lastSent = 0, result = null;
    let spoken = 0; // characters of the translation already handed to the voice
    // Start the voice as soon as the first complete sentence of the translation exists, instead of
    // waiting for the whole answer. Only whole sentences are sent, so nothing is spoken twice or cut.
    let skipSent = false;
    const speakReady = (final: boolean) => {
      if (!this.settings.speak) return;
      if (epoch !== this.epoch) { if (!skipSent) { skipSent = true; this.tx.sendJson({ t: 'skip', id, reason: 'user' }); } return; }
      const text = cleanTranslation(acc);
      let end = final ? text.length : -1;
      if (!final) {
        const re = /[។៕!?！？。](?=\s|$)|\.(?=\s)/g;
        let m: RegExpExecArray | null;
        while ((m = re.exec(text))) if (m.index + 1 < text.length) end = m.index + 1; // a later part exists: this sentence is complete
      }
      if (end <= spoken) return;
      const part = text.slice(spoken, end).trim();
      spoken = end;
      if (part) this.speak(id, part, tgtLang, lat, p.cutAt, p.voice);
    };
    for (let attempt = 0; attempt < 2 && !result && !this.closed; attempt++) {
      if (spoken > 0) break; // part of it is already being spoken: a second, different answer would not match
      acc = '';
      try {
        result = await this.providers.translate.translate(
          { text: p.text, srcLang: p.lang, tgtLang, mode: this.settings.mode, register: this.settings.register, context: boundedContext(this.mem.context), endOfPhrase: p.endOfPhrase,
            // 3.7: only the dictionary entries used in this sentence or its context (saves free tokens)
            glossary: relevantGlossary([this.settings.glossary, this.glossary].filter((g) => g.trim()).join('\n'), [p.text, ...this.mem.context.slice(-2).map((c) => c.src)].join('\n')) },
          (d) => {
            if (lat.translateFirstMs === undefined) lat.translateFirstMs = this.now() - p.cutAt;
            acc += d;
            if (this.now() - lastSent > 120) { lastSent = this.now(); this.tx.sendJson({ ...base, text: cleanTranslation(acc), done: false }); }
            speakReady(false);
          },
          this.abortAll.signal,
        );
      } catch (e) {
        if (this.closed) return;
        const err = e as Error & { code?: string; resetAt?: number };
        console.error(`[session ${this.id.slice(0, 8)}] translate error (attempt ${attempt + 1}):`, err.message);
        const stop = isTemporary(err, this.now()) ? undefined : STOP_CODES[err.code ?? ''];
        if (stop) {
          // An allowance is used up (or the session is not permitted): retrying or silently
          // switching service would be wrong. Show the words that were heard, then stop and say why.
          this.tx.sendJson({ ...base, text: '', done: true });
          this.tx.sendJson({ t: 'error', code: stop, message: err.message, fatal: true, resetAt: err.resetAt });
          this.close();
          return;
        }
      }
    }
    if (this.closed) return;
    if (!result && spoken > 0) {
      // the stream broke after the voice had started: keep what was translated, and say so
      const partial = cleanTranslation(acc);
      this.tx.sendJson({ ...base, text: partial, done: true, lat });
      this.tx.sendJson({ t: 'error', code: 'translate_failed', message: 'translation was cut short for one sentence', fatal: false });
      this.mem.context.push({ src: p.text, tgt: partial });
      if (this.mem.context.length > CONTEXT_PAIRS) this.mem.context.shift();
      speakReady(true);
      return;
    }
    if (!result) {
      // Never lose content silently: the listener sees the original words and is told the translation failed.
      this.tx.sendJson({ ...base, text: '', done: true });
      this.tx.sendJson({ t: 'error', code: 'translate_failed', message: 'translation failed for one sentence', fatal: false });
      return;
    }
    this.mem.usage.llmIn += result.inTokens; this.mem.usage.llmOut += result.outTokens;
    this.ledger.add({ llmIn: result.inTokens, llmOut: result.outTokens });
    const text = cleanTranslation(result.text);
    lat.translateMs = this.now() - p.cutAt;
    this.tx.sendJson({ ...base, text, done: true, lat });
    if (!text) return; // filler / noise: nothing to say
    this.mem.context.push({ src: p.text, tgt: text });
    if (this.mem.context.length > CONTEXT_PAIRS) this.mem.context.shift();
    acc = result.text;
    speakReady(true);
  }

  // ---------------------------------------------------------------- voice

  /** Estimated ms of translated audio the listener still has to hear. */
  private lagMs(): number {
    const sinceReport = this.clientReportAt ? this.now() - this.clientReportAt : 0;
    const client = Math.max(0, this.clientQueuedMs + this.sentSinceReportMs - sinceReport);
    const pending = this.jobs.reduce((n, j) => n + (j.skipped ? 0 : j.estMs), 0);
    return client + pending;
  }

  private speak(id: number, text: string, lang: string, lat: Latency, cutAt: number, voice: DubVoice = fixedVoice(this.fixedGender())): void {
    const job: TtsJob = {
      id, lang, text, voice, boost: 1, started: false, chunks: [], done: false, failed: false, skipped: false, seq: 0,
      estMs: (text.length * EST_MS_PER_CHAR) / this.settings.rate, lat, cutAt, translatedAt: this.now(), abort: new AbortController(),
    };
    const lag = this.lagMs();
    if (this.settings.catchUp && this.settings.mode === 'tv' && lag > LAG_HARD_MS) {
      // Far behind live television: the words stay on screen, the voice jumps ahead. The app shows this.
      this.tx.sendJson({ t: 'skip', id, reason: 'catch_up' });
      return;
    }
    job.boost = 1 + Math.min(MAX_BOOST, Math.max(0, (lag - LAG_SOFT_MS) / 15_000));
    this.jobs.push(job);
    this.runTts();
  }

  private runTts(): void {
    for (const job of this.jobs) {
      if (this.ttsRunning >= TTS_PARALLEL) break;
      if (job.started || job.done) continue;
      job.started = true;
      this.ttsRunning++;
      const spoken = job.lang === 'km' && this.cfg.spellNumbers ? khmerSpeakable(job.text) : job.text;
      const signal = anySignal(job.abort.signal, this.abortAll.signal);
      this.mem.usage.ttsChars += spoken.length;
      this.ledger.add({ ttsChars: spoken.length });
      this.providers.tts
        .synthesize({ text: spoken, lang: job.lang, gender: job.voice.gender, pitchPct: job.voice.pitchPct + exprProsody(job.voice.expr).pitchPct, rate: this.settings.rate * job.boost * exprProsody(job.voice.expr).rateMul, format: this.settings.audioOut }, (audio) => {
          if (job.lat.ttsFirstMs === undefined) { job.lat.ttsFirstMs = this.now() - job.translatedAt; job.lat.totalMs = this.now() - job.cutAt; }
          job.chunks.push(audio);
          this.drain();
        }, signal)
        .catch((e: Error) => {
          if (this.closed) return;
          console.error(`[session ${this.id.slice(0, 8)}] tts error:`, e.message);
          job.failed = true;
        })
        .finally(() => {
          job.done = true;
          this.ttsRunning--;
          this.drain();
          this.runTts();
        });
    }
  }

  /** Send audio strictly in sentence order: only the oldest unfinished sentence streams; later ones wait their turn. */
  private drain(): void {
    while (this.jobs.length && !this.closed) {
      const job = this.jobs[0]!;
      if (this.settings.audioOut === 'mp3') {
        // an MP3 can only be decoded as a whole file: send it in one frame when complete
        if (!job.done) return;
        if (job.chunks.length) this.sendAudio(job, concat(job.chunks), true);
        job.chunks = [];
      } else {
        while (job.chunks.length) {
          const c = job.chunks.shift()!;
          this.sendAudio(job, c, false);
        }
        if (!job.done) return;
        if (job.seq > 0) this.sendAudio(job, new Uint8Array(0), true);
      }
      if (job.failed && job.seq === 0) {
        this.tx.sendJson({ t: 'skip', id: job.id, reason: 'tts_failed' });
        this.tx.sendJson({ t: 'error', code: 'tts_failed', message: 'the voice failed for one sentence', fatal: false });
      }
      this.jobs.shift();
    }
    this.refreshState();
  }

  private sendAudio(job: TtsJob, payload: Uint8Array, last: boolean): void {
    const ms = this.settings.audioOut === 'pcm' ? (payload.length / 2 / TTS_PCM_SAMPLE_RATE) * 1000 : job.estMs;
    this.sentSinceReportMs += ms;
    job.estMs = Math.max(0, job.estMs - ms);
    const seq = job.seq++;
    this.tx.sendAudio(
      { id: job.id, seq, last, format: this.settings.audioOut, sampleRate: TTS_PCM_SAMPLE_RATE, lang: job.lang, lat: seq === 0 ? job.lat : undefined },
      payload,
    );
  }

  // ---------------------------------------------------------------- state, usage, limits

  private refreshState(): void {
    if (this.closed || this.paused) return;
    this.setState(this.translating || this.queue.length ? 'translating' : 'listening');
  }

  private setState(s: EngineState): void {
    if (s === this.state) return;
    this.state = s;
    this.tx.sendJson({ t: 'state', state: s });
  }

  private sendUsage(): void {
    if (this.closed) return;
    this.tx.sendJson({
      t: 'usage',
      sessionUsd: this.providers.simulated ? 0 : round(this.ledger.sessionUsd(this.mem.usage)),
      dayUsd: round(this.ledger.dayUsd()),
      dayLimitUsd: this.ledger.dayLimitUsd(),
      sessionMinutes: Math.round((this.mem.usage.sttSeconds / 60) * 10) / 10,
    });
  }

  private checkLimits(): boolean {
    const reason = this.ledger.limitReached();
    if (!reason) return true;
    this.tx.sendJson({ t: 'error', code: 'limit_reached', message: reason, fatal: true });
    this.close();
    return false;
  }
}

function normLangOrAuto(l: string): string { return l === 'auto' ? 'auto' : normLang(l); }
function tail(s: string, n: number): string { return s.length > n ? '…' + s.slice(-n) : s; }

const round = (n: number) => Math.round(n * 10000) / 10000;

function newId(): string {
  const c = globalThis.crypto as Crypto | undefined;
  if (c?.randomUUID) return c.randomUUID();
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => ((Math.random() * 16) | (ch === 'x' ? 0 : 8)).toString(16));
}

function concat(parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

/** AbortSignal.any with a fallback for browsers that lack it (Safari < 17.4). */
function anySignal(...signals: AbortSignal[]): AbortSignal {
  const any = (AbortSignal as unknown as { any?: (s: AbortSignal[]) => AbortSignal }).any;
  if (any) return any(signals);
  const ctl = new AbortController();
  for (const s of signals) {
    if (s.aborted) { ctl.abort(); break; }
    s.addEventListener('abort', () => ctl.abort(), { once: true });
  }
  return ctl.signal;
}
