package com.chandyhack.khmerlive

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationManager
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioPlaybackCaptureConfiguration
import android.media.AudioRecord
import android.media.MediaRecorder
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.Process
import android.util.Log
import com.chandyhack.khmerlive.core.SmartDubbing
import com.chandyhack.khmerlive.core.SpeakerAnalysis
import com.chandyhack.khmerlive.core.TurnBudget
import com.chandyhack.khmerlive.core.Output
import com.chandyhack.khmerlive.core.SubtitleTimeline
import com.chandyhack.khmerlive.core.Turns
import com.chandyhack.khmerlive.core.ApiClient
import com.chandyhack.khmerlive.core.ApiException
import com.chandyhack.khmerlive.core.AzureTokenCache
import com.chandyhack.khmerlive.core.Bookmarks
import com.chandyhack.khmerlive.core.DropReport
import com.chandyhack.khmerlive.core.ErrorMessages
import com.chandyhack.khmerlive.core.FocusPolicy
import com.chandyhack.khmerlive.core.IdlePolicy
import com.chandyhack.khmerlive.core.Continuity
import com.chandyhack.khmerlive.core.LiveMetrics
import com.chandyhack.khmerlive.core.LiveStop
import com.chandyhack.khmerlive.core.VoiceBoost
import com.chandyhack.khmerlive.core.LagStatus
import com.chandyhack.khmerlive.core.MusicGate
import com.chandyhack.khmerlive.core.OutputPolicy
import com.chandyhack.khmerlive.core.Pace
import com.chandyhack.khmerlive.core.Pcm
import com.chandyhack.khmerlive.core.Pipeline
import com.chandyhack.khmerlive.core.RecordingChunker
import com.chandyhack.khmerlive.core.SessionInfo
import com.chandyhack.khmerlive.core.SilenceWatch
import com.chandyhack.khmerlive.core.TransitionDetector
import com.chandyhack.khmerlive.core.UsageMeter
import com.chandyhack.khmerlive.core.VoiceRouter
import com.chandyhack.khmerlive.core.GeminiVoiceEngine
import com.chandyhack.khmerlive.core.VoiceEngine
import com.chandyhack.khmerlive.core.NetCause
import com.chandyhack.khmerlive.core.NetFacts
import com.chandyhack.khmerlive.core.OutageLog
import com.chandyhack.khmerlive.core.Reachability
import java.io.IOException
import java.text.DateFormat
import java.util.Date
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

/**
 * The foreground service that keeps translating while the user watches something else.
 *
 * Phone-audio source: MediaProjection + AudioPlaybackCaptureConfiguration (usages MEDIA, GAME,
 * UNKNOWN; this app's own uid excluded so the Khmer voice is never fed back in). Android decides
 * what may be captured: apps that opt out, and protected content, arrive as silence, and nothing
 * here tries to get around that.
 * Microphone source: the built-in microphone with the VOICE_RECOGNITION source; no communication
 * mode is requested, so Bluetooth headphones stay in their music (A2DP) profile.
 *
 * Nothing is written to storage: audio lives in memory until it has been sent, text until the
 * session ends.
 */
class TranslateService : Service() {
    private lateinit var prefs: Prefs
    private lateinit var tokens: TokenStore
    private lateinit var api: ApiClient
    private lateinit var focus: FocusController
    private lateinit var voiceAttrs: AudioAttributes
    private val main = Handler(Looper.getMainLooper())

    @Volatile private var running = false
    @Volatile private var paused = false
    @Volatile private var inCall = false
    /** why the translation is interrupted right now: "" | "offline" | "waiting" | "reconnecting" (Gemini) |
     *  4.1.1: "unreachable" (the server cannot be reached) | "service" (the server or the free service failed) */
    @Volatile private var down = ""
    @Volatile private var waitUntil = 0L
    private var wakeLock: android.os.PowerManager.WakeLock? = null
    private var wifiLock: android.net.wifi.WifiManager.WifiLock? = null
    @Volatile private var sessionStartedAt = 0L
    @Volatile private var speaking = false
    @Volatile private var resetChunker = false
    private val pending = HashSet<Int>()

    @Volatile private var source = "media"
    private var projection: MediaProjection? = null
    @Volatile private var pipeline: Pipeline? = null
    /** 3.5: the experimental direct engine; null = the Standard pipeline receives the sound */
    @Volatile private var gemini: GeminiRunner? = null
    private var standardVoice: () -> String? = { null }
    private var chunker: RecordingChunker? = null
    private var player: PcmPlayer? = null
    private var azure: AzureVoiceEngine? = null
    private var device: DeviceVoiceEngine? = null
    private var overlay: Overlay? = null
    /** 3.9 floating subtitles: what to show and when (memory only), and the optional window that shows it */
    private val subs = SubtitleTimeline()
    private var subtitleWin: SubtitleOverlay? = null
    /** 3.9: Live media speaks unless the listener chose subtitles only (then no voice request is made) */
    private fun speaks(): Boolean = source != "media" || Output.speaks(prefs.liveOutput)
    private var sessionThread: Thread? = null
    private var captureThread: Thread? = null
    @Volatile private var activeRecord: AudioRecord? = null
    private var timer: ScheduledExecutorService? = null
    private val meter = UsageMeter()
    private var lastNotified: Triple<Status, String, Boolean>? = null
    @Volatile private var skipRequested = false

    private val drops = DropReport()
    private var dropsScheduled = false // main thread only
    private val idle = IdlePolicy()
    /** 4.1.1: Android's validated network + the server's ping, to tell "no internet" from everything else */
    private lateinit var reach: Reachability
    private lateinit var outages: OutageLog
    /** the session thread waits here between start attempts; a network change wakes it at once */
    private val startLock = Object()
    private var netCallback: android.net.ConnectivityManager.NetworkCallback? = null
    /** classification needs a request (the ping): never on the main thread */
    private val checks = Executors.newSingleThreadExecutor { r -> Thread(r, "kl-net-check").apply { isDaemon = true } }
    /** the capture thread waits here while paused; resume / stop wake it at once */
    private val holdLock = Object()
    private val output = OutputPolicy(setOf(
        AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO, AudioDeviceInfo.TYPE_BLE_HEADSET,
        AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_USB_HEADSET,
    ))
    private var outputWatched = false

    /** Sound is about to move from headphones to the loudspeaker. */
    private val noisy = object : BroadcastReceiver() {
        override fun onReceive(c: Context?, i: Intent?) {
            if (i?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) onOutput(output.onNoisy(running && !paused, prefs.pauseOnUnplug))
        }
    }
    private val devices = object : AudioDeviceCallback() {
        override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>?) = devicesChanged()
        override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>?) = devicesChanged()
    }

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Prefs.localized(base))
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this); tokens = TokenStore(this)
        api = ApiClient({ prefs.baseUrl }, { tokens.get() }, { prefs.spend }, register = { prefs.register }, glossary = { prefs.glossary })
        reach = Reachability({ networkValidated() }, { api.pingMs() })
        outages = OutageLog(prefs.outageLog, { prefs.outageLog = it }).also { LiveMetrics.outages = it }
        voiceAttrs = voiceAttributes(prefs)
        // another app takes the sound: hold the voice for a moment, or pause (microphone source only — see FocusPolicy)
        focus = FocusController(this, voiceAttrs, FocusPolicy { source == "mic" }) { a -> main.post { onFocus(a) } }
        Notifications.channels(this)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> begin(intent)
            ACTION_PAUSE -> { output.onUserAction(); setPaused(true) }
            ACTION_RESUME -> { output.onUserAction(); setPaused(false) }
            ACTION_REFRESH -> refresh()
            ACTION_SKIP -> skip()
            ACTION_CATCH_UP -> catchUp()
            ACTION_REPLAY -> replay()
            ACTION_REPLAY_LINE -> replayLine(replayLineId)
            ACTION_BOOKMARK -> bookmark()
            ACTION_SHOW_OVERLAY -> setOverlayHidden(false)
            ACTION_HIDE_OVERLAY -> setOverlayHidden(true)
            ACTION_STOP -> end("", reason = "user")
            // Restarted by Android without an intent: the capture permission is gone with the old
            // process and cannot be re-used, so there is nothing to resume. The user presses Start again.
            else -> if (!running) { stopSelf() }
        }
        return START_NOT_STICKY
    }

    // ---- start ------------------------------------------------------------------------------------

    private fun begin(intent: Intent) {
        if (running) return
        source = if (intent.getStringExtra(EXTRA_SOURCE) == "mic") "mic" else "media"
        AppState.update { AppState.Snapshot(status = Status.STARTING, paceSeconds = Pace.of(prefs.pace).max, source = source) }
        // Android 14+: the foreground service of type mediaProjection may only start after the user
        // accepted the capture dialog (the activity did that), and before getMediaProjection().
        try {
            when {
                source == "media" -> startForeground(Notifications.ID_MEDIA, notification(Status.STARTING), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or micTypeIfAllowed())
                Build.VERSION.SDK_INT >= 30 -> startForeground(Notifications.ID_MEDIA, notification(Status.STARTING), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
                else -> startForeground(Notifications.ID_MEDIA, notification(Status.STARTING)) // Android 10 has no microphone type yet
            }
        } catch (e: Exception) {
            Log.w(TAG, "startForeground failed", e)
            AppState.sessionEnded(getString(R.string.m_start_failed)); stopSelf(); return
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { end(getString(R.string.perm_mic_needed_media), reason = "permission"); return }
        running = true; paused = false; down = ""; waitUntil = 0L; inCall = false; speaking = false; skipRequested = false
        sessionStartedAt = System.currentTimeMillis()
        LiveMetrics.newSession(sessionStartedAt)
        LiveMetrics.fgs = true
        outages.add("start", source)
        watchNetwork(true)
        AppState.clearHistory() // 3.9: the transcript of the previous session is gone when a new one starts
        holdLocks(true)
        noteOutput()
        synchronized(pending) { pending.clear() }
        drops.reset()
        watchOutput(true)

        if (source == "media") {
            val data: Intent? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(EXTRA_DATA, Intent::class.java) else @Suppress("DEPRECATION") intent.getParcelableExtra(EXTRA_DATA)
            val mp = try {
                if (data == null) null else getSystemService(MediaProjectionManager::class.java).getMediaProjection(intent.getIntExtra(EXTRA_CODE, Activity.RESULT_CANCELED), data)
            } catch (e: Exception) { Log.w(TAG, "getMediaProjection failed", e); null }
            if (mp == null) { end(getString(R.string.m_capture_failed), reason = "capture_failed"); return }
            // Android ends the projection itself in several cases (another capture starts, the user
            // taps the system "stop sharing" chip, on recent versions also when the screen locks).
            mp.registerCallback(object : MediaProjection.Callback() {
                override fun onStop() {
                    LiveMetrics.consent = "ended"
                    if (!running) return
                    outages.add("consent", if (screenLocked()) "ended by Android at screen lock" else "ended by Android")
                    // 3.6.1: Android 15 QPR1 and later end every screen sharing when the screen locks. That cannot be
                    // prevented or bypassed: say exactly that, and offer "Continue" (Android's own dialog asks again).
                    val locked = screenLocked()
                    end(getString(if (locked) R.string.m_projection_locked else R.string.m_projection_ended), notify = true,
                        reason = if (locked) "screen_locked" else "projection_ended")
                }
            }, main)
            projection = mp
        }
        if (prefs.overlay && android.provider.Settings.canDrawOverlays(this)) overlay = Overlay(this, prefs, keepScreenOn = source == "media" && Build.VERSION.SDK_INT >= 35).also { it.show() }
        subs.clear(); syncSubtitleWindow()
        sessionThread = Thread({ runSession() }, "kl-session").also { it.start() }
        publish()
    }

    /** Type microphone as well when it may be used: keeps recording allowed whatever the Android version requires. */
    private fun micTypeIfAllowed(): Int =
        if (Build.VERSION.SDK_INT >= 30 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0

    private fun runSession() {
        // 1. the server decides the engines. 4.1.1: no time limit any more (the 5-minute "no internet, stopped" ended
        // sessions that met a provider outage or a server hiccup at Start). Only a real stop ends it; everything else is
        // shown with its true cause and tried again with back-off (1 s … 30 s, or what the server asked), at once after
        // a change of network.
        var info: SessionInfo? = null
        var wait = 0L
        while (running && info == null) {
            var asked = 0L
            try { info = api.session() } catch (e: Exception) {
                if (e is InterruptedException) return
                if (e !is IOException && e !is ApiException) { Log.w(TAG, "session", e) }
                val cause = reach.classify(e)
                if (cause.stops && e is ApiException) { fatal(e); return }
                LiveMetrics.failure(e, cause)
                asked = NetCause.askedWaitMs(e)
                down(cause, System.currentTimeMillis() + maxOf(asked, idle.nextStartWait(wait)), e)
            }
            if (info != null) break
            wait = idle.nextStartWait(wait)
            val until = System.currentTimeMillis() + maxOf(wait, asked)
            try {
                synchronized(startLock) { while (running && System.currentTimeMillis() < until && !netChanged) startLock.wait(maxOf(1L, until - System.currentTimeMillis())) ; netChanged = false }
            } catch (_: InterruptedException) { return }
        }
        if (!running || info == null) return
        info.renewToken?.let { t -> try { tokens.set(t) } catch (_: Exception) { } }
        setUp()
        // A server without real services answers "simulated": this app has no mock engines and never invents a translation.
        if (info.simulated || info.stt == "demo" || info.translate == "demo") { end(getString(R.string.m_simulated), reason = "simulated"); return }

        // 3.5: which engine. Gemini Live only when the user chose it, for internal media sound, and the server allows it
        // (set up, free only, under its daily cap). Otherwise Standard, with the reason shown.
        LiveMetrics.engineSelected = prefs.engine
        val wantGemini = prefs.engine == "gemini" && source == "media"
        val useGemini = wantGemini && info.liveAvailable
        if (wantGemini && !useGemini) {
            LiveMetrics.engineFallback = "gemini not available: ${info.liveReason}"
            val text = getString(when (info.liveReason) { "daily_cap", "cooling" -> R.string.eg_quota; "off", "no_key", "billing_unconfirmed", "old_server" -> R.string.eg_not_set_up; else -> R.string.eg_unavailable })
            AppState.update { it.copy(message = text) }
        }

        // 2. voice providers (4.2 Smart Voice Manager): the ones the server allows for this session that this phone can build.
        // VoiceRouter picks one per sentence in the user's order (voiceOrder), moves on when one is used up, limited or
        // down, and comes back by itself after the reset — without touching capture, recognition, translation or subtitles.
        val engines = ArrayList<VoiceEngine>()
        val p = PcmPlayer(voiceAttrs, { prefs.volume }, { VoiceBoost.of(prefs.voiceBoost) }, { focus.headphones() }).also { player = it }
        for (name in info.tts.distinct()) when (name) {
            "azure" -> engines.add(AzureVoiceEngine(
                AzureTokenCache({ api.azureToken() }, fetchAvoiding = { res -> api.azureToken(res) }, onRefused = { res, kind -> reportRefused(res, kind) }),
                info.azureRegion, { if (prefs.voice == "male") info.voiceMale else info.voiceFemale }, meter, p,
                voiceFor = { g -> if (g == "male") info.voiceMale else info.voiceFemale }).also { azure = it })
            // Gemini voice: Live media only (public content; this service is never confidential), as the server offered it
            "gemini" -> if (source == "media") engines.add(GeminiVoiceEngine(
                speak = { text, voice, style, rate -> api.geminiVoice(text, voice, style, rate, "tv") },
                preset = { g -> if (g == "male") prefs.geminiMale else prefs.geminiFemale },
                offered = info.geminiVoices, defaultGender = { prefs.voice },
                play = { a, c -> p.play(StreamedAudio().also { s -> s.voiceKey = "gemini:" + a.voice; s.append(a.pcm, a.pcm.size); s.finish(null) }, c) },
                onSpoken = { a -> LiveMetrics.voiceName = "Gemini · " + a.voice.ifEmpty { "?" } + if (a.provider.isNotEmpty()) " (${a.provider})" else "" },
            ))
            "device" -> DeviceVoiceEngine(this, p) { prefs.volume }.let { d -> device = d; if (d.available()) engines.add(d) }
        }
        // open the connection to the natural voice now, not with the first sentence (no characters are used)
        if (!useGemini) azure?.let { a -> Thread({ a.warmUp() }, "kl-voice-warm").apply { isDaemon = true; start() } }
        LiveMetrics.serverVoices = info.tts.joinToString(",")
        LiveMetrics.deviceTts = device?.description ?: ""
        val router = VoiceRouter(engines, { prefs.voiceOrder }, info.tts, classify = { e -> reach.classify(e) }, listener = voiceListener)
        LiveMetrics.voiceRouter = router
        voiceRouter = router
        val first = router.current()
        noteVoice(first, when {
            engines.isEmpty() -> "no voice available"
            "azure" !in info.tts -> "natural voice (Azure) not offered by the server"
            else -> ""
        })
        AppState.update { it.copy(voiceEngine = first, voiceKnown = true, message = if (engines.isEmpty()) getString(R.string.v_none) else it.message) }

        standardVoice = { router.lastSpoke() ?: router.current() }

        // 3. the pipeline
        // 3.6 Smart Dubbing: Live media only. The voice of each sentence follows the pitch of its own recording
        // (arithmetic on this phone, nothing sent, nothing kept); in any other source the fixed voice is used.
        val dubbing = SmartDubbing({ if (source == "media") prefs.voiceMatch else prefs.voice }, { prefs.voice }) { style, stats, ms, auto ->
            LiveMetrics.dubDecision(style, stats, ms, auto, System.currentTimeMillis())
        }
        val pipe = Pipeline(api, router, events, Pipeline.Options(
            dubbing = dubbing,
            userRate = { prefs.speed / 100.0 }, dropAllowed = { source == "media" }, spellNumbers = { info.spellNumbers },
            metrics = LiveMetrics.latency,
            onProvider = { kind, name -> if (kind == "stt") LiveMetrics.sttProvider = name else LiveMetrics.translateProvider = name },
            speak = { speaks() },
            classify = { e -> reach.classify(e).also { c -> LiveMetrics.failure(e, c) } },
        ))
        pipeline = pipe
        // playback capture is digital and may be ducked while the Khmer voice speaks: a lower "sound" threshold than for a microphone
        val gate = MusicGate()
        // 3.9 Smart Dubbing 2.0: with automatic voice matching, a recording is also cut where the speaker changes (capped per minute)
        val turnBudget = TurnBudget()
        val turnCheck: (ByteArray, ByteArray) -> Boolean = { before, after ->
            dubbing.auto() && source == "media" && Turns.changed(SpeakerAnalysis.analyze(before), SpeakerAnalysis.analyze(after)) && turnBudget.take(System.currentTimeMillis())
        }
        var chRef: RecordingChunker? = null
        val ch = RecordingChunker({ Pace.of(prefs.pace) }, if (source == "media") 0.002 else 0.008, turnCheck) { rec ->
            val turn = chRef?.startsNewTurn == true
            LiveMetrics.dubTurnCuts = chRef?.turnCuts ?: 0
            // plainly music or silence is not sent (saves free requests, avoids Whisper inventing words); when unsure it is sent
            if (!prefs.skipMusic || source != "media") pipe.submit(rec, turn)
            else when (gate.classify(rec).verdict) {
                MusicGate.Verdict.SEND -> pipe.submit(rec, turn)
                MusicGate.Verdict.MUSIC -> flashNotice(getString(R.string.music_skipped))
                MusicGate.Verdict.SILENCE -> Unit
            }
        }
        chunker = ch
        chRef = ch
        // 3b. Gemini Live, when chosen: it takes the sound instead of the chunker; the Standard pipeline above stays ready as the fallback
        val runner = if (useGemini) GeminiRunner(api, p, geminiEvents, online = { networkUp() }) { prefs.voiceMatch } else null
        // 3.9 subtitles only with Gemini Live: Google's service sends its voice anyway (no allowance is saved); it is not played
        runner?.muted = { !speaks() }
        LiveMetrics.engineActive = if (runner != null) "gemini" else "standard"
        if (runner != null) { LiveMetrics.live = runner.stats; LiveMetrics.sttProvider = "gemini-live"; LiveMetrics.translateProvider = info.liveModel; noteVoice("gemini", "") }
        timer = Executors.newScheduledThreadPool(2).also {
            it.scheduleWithFixedDelay({ reportUsage() }, 20, 20, TimeUnit.SECONDS)
            // how far the voice is behind, for the badge and "catch up" (published only when the badge changes)
            it.scheduleWithFixedDelay({ publishLag() }, 1, 1, TimeUnit.SECONDS)
            // 4.1.1: keep the wake lock's safety timeout ahead of a very long session (not while waiting in low power)
            it.scheduleWithFixedDelay({ if (running && !LiveMetrics.lowPower) holdLocks(true) }, 60, 60, TimeUnit.MINUTES)
        }
        main.post {
            // back on the main thread, where stop is handled: if Stop came in meanwhile, undo what was just built
            if (!running || pipeline !== pipe) {
                runner?.close()
                router.close(); if (voiceRouter === router) voiceRouter = null
                pipe.close(); timer?.shutdownNow(); timer = null
                azure?.close(); device?.close(); player?.release()
                azure = null; device = null; player = null; chunker = null; pipeline = null
                return@post
            }
            gemini = runner; runner?.start()
            captureThread = Thread({ capture(pipe, ch) }, "kl-capture").also { it.start() }
            publish()
        }
    }

    // ---- capture ----------------------------------------------------------------------------------

    private fun newRecord(): AudioRecord {
        val format = AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(Pcm.RATE).setChannelMask(AudioFormat.CHANNEL_IN_MONO).build()
        val size = maxOf(AudioRecord.getMinBufferSize(Pcm.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), Pcm.BYTES_PER_SEC)
        val b = AudioRecord.Builder().setAudioFormat(format).setBufferSizeInBytes(size)
        LiveMetrics.captureBufferMs = size * 1000 / Pcm.BYTES_PER_SEC; LiveMetrics.frameMs = Pcm.WINDOW * 1000 / Pcm.BYTES_PER_SEC
        if (source == "media") {
            val cfg = AudioPlaybackCaptureConfiguration.Builder(projection!!)
                .addMatchingUsage(AudioAttributes.USAGE_MEDIA).addMatchingUsage(AudioAttributes.USAGE_GAME).addMatchingUsage(AudioAttributes.USAGE_UNKNOWN)
                .excludeUid(Process.myUid()) // never capture this app's own Khmer voice
                .build()
            b.setAudioPlaybackCaptureConfig(cfg)
        } else {
            b.setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
        }
        @Suppress("MissingPermission") // checked in begin()
        return b.build()
    }

    private fun capture(pipe: Pipeline, ch: RecordingChunker) {
        Process.setThreadPriority(Process.THREAD_PRIORITY_AUDIO)
        var record: AudioRecord? = null
        val frame = ByteArray(Pcm.WINDOW)
        val detector = TransitionDetector()
        val silence = SilenceWatch()
        var n = 0
        var hint = SilenceWatch.Hint.NONE
        var recording = false
        try {
            while (running) {
                val hold = paused || inCall
                if (hold) {
                    // microphone / capture stream closed while paused: nothing is recorded
                    if (recording) { try { record?.stop() } catch (_: Exception) { }; recording = false }
                    ch.reset(); detector.reset(); silence.reset()
                    if (hint != SilenceWatch.Hint.NONE) { hint = SilenceWatch.Hint.NONE; AppState.update { it.copy(hint = "") } }
                    // no busy polling while paused: wait, woken at once by resume / stop; a call is checked twice a second
                    synchronized(holdLock) { if (running && (paused || inCall)) holdLock.wait(idle.pausedWaitMs) }
                    // the call ended: translation continues by itself only because it was the call that paused it;
                    // a pause the listener made (before or during the call) stays (paused is checked first above)
                    if (inCall && !focus.inCall()) { inCall = false; publish() }
                    continue
                }
                if (record == null) {
                    record = newRecord()
                    if (record.state != AudioRecord.STATE_INITIALIZED) throw IOException("AudioRecord not initialised")
                    activeRecord = record
                }
                if (!recording) {
                    try { record.startRecording() } catch (e: IllegalStateException) {
                        record.release(); record = newRecord(); activeRecord = record; record.startRecording()
                    }
                    recording = true
                }
                if (resetChunker) { resetChunker = false; ch.reset(); detector.reset() }
                if (skipRequested) { skipRequested = false; ch.reset() } // manual skip: the audio heard so far belongs to what was skipped
                var got = 0
                while (got < frame.size && running) {
                    val r = record.read(frame, got, frame.size - got)
                    if (r < 0) throw IOException("AudioRecord.read $r")
                    got += r
                }
                if (!running) break
                if (++n % 10 == 0 && focus.inCall()) { inCall = true; pipe.silence(); publish(); continue }
                // Half-duplex guard, where the Khmer voice could come back in: the microphone next to a loudspeaker.
                // Playback capture needs none (3.4): this app's own player is excluded by uid, and the phone's
                // engine playing by itself always uses the ASSISTANT usage, which the capture does not match.
                if (speaking && source == "mic" && !focus.headphones()) frame.fill(0)
                val rms = Pcm.rms(frame)
                if (source == "media") {
                    val h = silence.feed(rms, focus.mediaActive())
                    if (h != hint) {
                        hint = h
                        val text = when (h) { SilenceWatch.Hint.BLOCKED -> getString(R.string.hint_blocked); SilenceWatch.Hint.QUIET -> getString(R.string.hint_quiet); else -> "" }
                        AppState.update { it.copy(hint = text) }
                    }
                    // 4.1.1: a long stretch of nothing heard no longer ends the session (it ended films after 2 hours of quiet).
                    // The capture keeps waiting for sound at almost no cost; only the processor's wake lock is given back,
                    // and taken again the moment sound returns (IdlePolicy).
                    val low = idle.lowPower(silence.silentMs())
                    if (low != LiveMetrics.lowPower) lowPower(low)
                    if (gemini == null && prefs.detectTransitions) detector.feed(frame)?.let { t ->
                        // a new clip began: forget the audio, the queued speech and the context of the previous one
                        ch.keepTail(t.boundaryAgoMs * Pcm.BYTES_PER_SEC / 1000)
                        drops.newVideo()
                        pipe.transition()
                        subs.clear()
                        synchronized(pending) { pending.clear() }
                        flushDrops() // "New video — previous translation cleared", once
                        publish()
                        null
                    }
                }
                if (rms >= 0.0008) meter.addListen(0.1)
                // 3.5: one engine at a time receives the sound, so nothing is ever translated twice
                val g = gemini
                if (g != null) g.feed(frame, rms) else ch.write(frame)
            }
        } catch (_: InterruptedException) {
        } catch (e: Exception) {
            Log.w(TAG, "capture failed", e)
            if (running) main.post { end(getString(R.string.m_capture_failed), notify = true, reason = "capture_failed") }
        } finally {
            activeRecord = null
            try { record?.stop() } catch (_: Exception) { }
            try { record?.release() } catch (_: Exception) { }
        }
    }

    // ---- pipeline events --------------------------------------------------------------------------

    private val events = object : Pipeline.Events {
        override fun onHeard(id: Int, text: String, lang: String) { synchronized(pending) { pending.add(id) }; AppState.heard(id, text, lang); publish() }
        override fun onTranslated(id: Int, khmer: String) {
            synchronized(pending) { pending.remove(id) }
            LiveMetrics.lastTranslatedAt = System.currentTimeMillis()
            subs.translated(id, khmer, AppState.snapshot.lines.firstOrNull { it.id == id }?.source.orEmpty(), voiceWillSpeak = speaks())
            AppState.translated(id, khmer); publish()
        }
        override fun onVoiceStart(id: Int) = subs.voiceStarted(id)
        override fun onNoVoice(id: Int) = subs.voiceDropped(id)
        override fun onTranslateFailed(id: Int, source: String) { synchronized(pending) { pending.remove(id) }; AppState.failed(id); publish() }
        override fun onAudioSkipped(id: Int, reason: String) { subs.voiceDropped(id); if (drops.add(reason)) flushDrops() }
        override fun onRetrying() = flashNotice(getString(R.string.m_service_retrying))
        override fun onOnline(online: Boolean) { if (online) setUp() }
        override fun onLimited(untilMs: Long) = setDown("waiting", untilMs)
        override fun onInterrupted(cause: NetCause, untilMs: Long) { LiveMetrics.probes = pipeline?.probes ?: LiveMetrics.probes; down(cause, untilMs, null) }
        override fun onSpeaking(speaking: Boolean) { this@TranslateService.speaking = speaking; applyFocus(); publish() }
        override fun onRemaining(requests: Int, source: String?) = AppState.update { it.copy(remainingRequests = requests, remainingSource = source) }
        override fun onStretch(stretch: Double) { chunker?.stretch = stretch; AppState.update { it.copy(paceSeconds = minOf(25.0, Pace.of(prefs.pace).max * stretch)) } }
        override fun onFatal(e: ApiException) = fatal(e)
    }

    // ---- 4.2 Smart Voice Manager ---------------------------------------------------------------------

    @Volatile private var voiceRouter: VoiceRouter? = null
    /** "subtitles only" was announced since the last sentence that had a voice */
    @Volatile private var voiceLostNoted = false

    private val voiceListener = object : VoiceRouter.Listener {
        override fun onSwitch(from: String, to: String, why: VoiceRouter.SwitchReason) {
            meter.addSwitch()
            // Diagnostics: providers and the reason class only, never text
            outages.add("voice", "$from -> $to: ${why.wire}")
            LiveMetrics.continuity.note("voice $from -> $to (${why.wire})")
            val text = voiceSwitchText(this@TranslateService, from, to, why)
            main.post { if (running) { AppState.update { it.copy(voiceEngine = to, voiceKnown = true, message = text) }; flashNotice(text) } }
        }
        override fun onSpoke(id: String, chars: Int, synthesised: Boolean) {
            if (synthesised) meter.addVoiceChars(id, chars)
            val first = voiceRouter?.order()?.firstOrNull()
            noteVoice(id, if (id == first) "" else "${first ?: "?"} not speaking: ${voiceRouter?.state(first ?: "")?.wire ?: ""}")
            if (voiceLostNoted) { voiceLostNoted = false; main.post { if (running) AppState.update { it.copy(voiceEngine = id, voiceKnown = true) } } }
        }
        override fun onState(id: String, state: VoiceRouter.State, untilMs: Long, cause: NetCause?) {
            if (state != VoiceRouter.State.READY) LiveMetrics.lastVoiceError = "$id: ${cause?.wire ?: state.wire}"
        }
        override fun onNoVoice() {
            if (voiceLostNoted || voiceRouter?.lastSpoke() == null) return
            voiceLostNoted = true
            outages.add("voice", "no voice available: subtitles only")
            val text = getString(R.string.v_failed_none)
            main.post { if (running) { AppState.update { it.copy(voiceEngine = null, voiceKnown = true, message = text) }; flashNotice(text) } }
        }
    }

    /** Azure refused a synthesis: tell usage.php at once (the server then prefers another resource), off this thread. */
    private fun reportRefused(res: String, kind: String) {
        outages.add("voice", "azure resource refused: $kind")
        checks.execute { try { if (tokens.get() != null) api.usage(0.0, 0, azureRefused = res to kind) } catch (_: Exception) { } }
    }

    // ---- Gemini Live events (3.5) ------------------------------------------------------------------

    private val geminiEvents = object : GeminiRunner.Callbacks {
        override fun onLine(id: Int, source: String, khmer: String, lang: String, done: Boolean) {
            AppState.heard(id, source, lang.substringBefore('-'))
            if (khmer.isNotEmpty()) { AppState.translated(id, khmer); subs.translated(id, khmer, source, voiceWillSpeak = false) }
            publish()
        }
        override fun onSpeaking(speaking: Boolean) { this@TranslateService.speaking = speaking; applyFocus(); publish() }
        override fun onState(state: String) {
            gemini?.let { LiveMetrics.voiceName = it.stats.voice; if (it.stats.model.isNotEmpty()) LiveMetrics.translateProvider = it.stats.model }
            // 3.6.1: every interruption is shown and logged, and so is the recovery
            when (state) {
                // 4.1.1: Gemini's "offline" means its connection failed without an HTTP answer: verify before saying "no internet"
                "offline", "unreachable" -> checks.execute { if (running && gemini != null) down(reach.classify(IOException("gemini: $state")), 0L, null) }
                "waiting" -> setDown("waiting")
                "reconnecting" -> { if (down != "reconnecting") flashNotice(getString(R.string.eg_reconnecting)); setDown("reconnecting") }
                "live", "idle" -> setUp()
            }
            publish()
        }
        override fun onStop(why: LiveStop, resetAt: Long, detail: String) { main.post { geminiStopped(why, detail) } }
    }

    /**
     * Gemini Live cannot continue (allowance used up, refused, unreachable): say so and carry on with the Standard
     * pipeline, which was built at the start and only ever receives sound heard from now on. Nothing paid is tried.
     */
    private fun geminiStopped(why: LiveStop, detail: String) {
        val g = gemini ?: return
        gemini = null
        g.close()
        if (!running) return
        if (why == LiveStop.UNAUTHORIZED) { tokens.clear(); end(errorText(ErrorMessages.Key.UNAUTHORIZED), notify = true, reason = "unauthorized"); return }
        setUp(quiet = true); speaking = false; resetChunker = true
        LiveMetrics.continuity.note("switched to Standard: ${why.name.lowercase()}")
        outages.add("engine", "Gemini Live -> Standard: ${why.name.lowercase()}")
        LiveMetrics.engineActive = "standard"
        LiveMetrics.engineFallback = "${why.name.lowercase()}${if (detail.isNotEmpty()) ": " + detail.take(80) else ""}"
        LiveMetrics.sttProvider = ""; LiveMetrics.translateProvider = ""
        noteVoice(standardVoice(), "")
        val text = getString(if (why == LiveStop.QUOTA) R.string.eg_quota else R.string.eg_unavailable)
        AppState.update { it.copy(message = text) }
        flashNotice(text)
        applyFocus(); publish()
    }

    private fun fatal(e: ApiException) {
        val reset = if (e.resetAt > 0) "\n" + getString(R.string.m_reset_at, DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(e.resetAt * 1000))) else ""
        // free allowance spent: stop and say so, with the time it comes back. Nothing paid is tried.
        // An unknown code gets a neutral message, never "free allowance used up" (ErrorMessages).
        val key = ErrorMessages.key(e)
        if (key == ErrorMessages.Key.UNAUTHORIZED) tokens.clear()
        val msg = errorText(key) + if (ErrorMessages.showsReset(key)) reset else ""
        val reason = when (key) { ErrorMessages.Key.FREE_EXHAUSTED, ErrorMessages.Key.LIMIT_REACHED -> "quota"; ErrorMessages.Key.UNAUTHORIZED -> "unauthorized"; else -> "error" }
        main.post { end(msg, notify = true, reason = reason) }
    }

    private fun errorText(k: ErrorMessages.Key): String = errorText(this, k)

    /** One notice per ~1.5 s for dropped sentences (DropReport), shown on the main thread. */
    private fun flushDrops() { main.post { flushDropsNow() } }

    private fun flushDropsNow() {
        drops.poll()?.let { n ->
            flashNotice(when {
                n.newVideo -> getString(R.string.new_clip_cleared)
                n.skipped > 0 -> resources.getQuantityString(R.plurals.sentences_skipped, n.skipped, n.skipped)
                else -> getString(R.string.skipped_manual)
            })
        }
        if (drops.pending() && !dropsScheduled) {
            dropsScheduled = true
            main.postDelayed({ dropsScheduled = false; flushDropsNow() }, maxOf(50L, drops.nextAt() - System.currentTimeMillis()))
        }
    }

    private fun publishLag() {
        val lag = pipeline?.speechLagMs() ?: 0L
        val shown = if (running && !paused && !inCall) LagStatus.published(lag) else 0L
        if (AppState.snapshot.lagMs != shown) AppState.update { it.copy(lagMs = shown) }
    }

    // ---- headphones / audio focus -----------------------------------------------------------------

    private fun watchOutput(on: Boolean) {
        val am = getSystemService(AudioManager::class.java) ?: return
        if (on && !outputWatched) {
            output.start(focus.outputTypes())
            val f = IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY)
            try {
                if (Build.VERSION.SDK_INT >= 33) registerReceiver(noisy, f, RECEIVER_NOT_EXPORTED) else registerReceiver(noisy, f)
                am.registerAudioDeviceCallback(devices, main)
                outputWatched = true
            } catch (e: Exception) { Log.w(TAG, "output watch", e) }
        } else if (!on && outputWatched) {
            outputWatched = false
            try { unregisterReceiver(noisy) } catch (_: Exception) { }
            try { am.unregisterAudioDeviceCallback(devices) } catch (_: Exception) { }
        }
    }

    private fun devicesChanged() {
        if (!running) return
        noteOutput()
        onOutput(output.onDevices(focus.outputTypes(), running && !paused, paused, prefs.pauseOnUnplug, prefs.resumeOnReconnect))
    }

    private fun onOutput(a: OutputPolicy.Action) {
        when (a) {
            OutputPolicy.Action.PAUSE -> autoPause(getString(R.string.unplug_paused))
            OutputPolicy.Action.RESUME -> setPaused(false)
            OutputPolicy.Action.NONE -> Unit
        }
    }

    private fun onFocus(a: FocusPolicy.Action) {
        when (a) {
            FocusPolicy.Action.HOLD_VOICE -> pipeline?.holdVoice(true)
            FocusPolicy.Action.RELEASE_VOICE -> pipeline?.holdVoice(false)
            // microphone source only; the listener resumes
            FocusPolicy.Action.PAUSE_SESSION -> autoPause(getString(R.string.focus_paused))
            FocusPolicy.Action.NONE -> Unit
        }
    }

    /** Paused by the app itself, with the reason shown in the floating controller, the notification and the screen. */
    private fun autoPause(reason: String) {
        if (!running || paused) return
        setPaused(true, reason)
    }

    /** For Diagnostics: where the sound goes, the channel and the settings in force. */
    private fun noteOutput() {
        LiveMetrics.route = focus.route(); LiveMetrics.mediaVolume = focus.mediaVolume()
        LiveMetrics.channel = prefs.voiceChannel; LiveMetrics.boostAsked = prefs.voiceBoost
        val pace = Pace.of(prefs.pace); LiveMetrics.pace = pace.name.lowercase(); LiveMetrics.pauseMs = pace.pauseMs
    }

    private fun noteVoice(engine: String?, fallback: String) {
        LiveMetrics.voiceEngine = engine ?: ""
        LiveMetrics.fallback = fallback
        if (engine == "device") LiveMetrics.voiceName = device?.description ?: ""
        if (engine == null) LiveMetrics.voiceName = ""
    }

    private var noticeSeq = 0
    private fun flashNotice(text: String) {
        val mine = ++noticeSeq
        AppState.update { it.copy(notice = text) }
        main.postDelayed({ if (mine == noticeSeq) AppState.update { it.copy(notice = "") } }, 4000)
    }

    private fun applyFocus() = focus.update(prefs.audioMode, running && !paused && !inCall, speaking)

    private fun reportUsage() {
        if (tokens.get() == null) return
        val gem = gemini?.takeSeconds() ?: 0.0
        var first = true
        meter.flush { r -> api.usage(r.listenSeconds, r.azureChars, if (first) gem else 0.0, r.azureRes, r.voiceChars, r.switches); first = false }
    }

    // ---- pause / settings / stop --------------------------------------------------------------------

    /** Manual skip: drop what is queued / being translated for the current clip and silence the voice now. */
    private fun skip() {
        if (!running) return
        skipRequested = true
        drops.manualSkip()
        gemini?.flushVoice()
        pipeline?.skip()
        synchronized(pending) { pending.clear() }
        flushDrops()
        publish()
    }

    /** "Catch up" (voice far behind): the waiting audio is dropped and the voice stops; recognition and subtitles go on. */
    private fun catchUp() {
        if (!running || paused) return
        drops.manualSkip()
        gemini?.flushVoice()
        pipeline?.catchUp()
        flushDrops()
        publishLag()
    }

    /** Say the last Khmer sentence again. */
    private fun replay() {
        if (!running || paused) return
        if (pipeline?.replay() != true) flashNotice(getString(R.string.nothing_to_replay))
    }

    /** 3.9: a line chosen in the session transcript is spoken again (only while the session runs). */
    private fun replayLine(id: Int) {
        if (!running || paused) return
        val km = AppState.history.find(id)?.khmer
        if (km == null || pipeline?.replayText(km) != true) flashNotice(getString(R.string.nothing_to_replay))
    }

    /** Remember this moment (memory only; the web app takes the marks with mediaBookmarks()). */
    private fun bookmark() {
        if (!running) return
        val s = AppState.snapshot
        AppState.bookmarks.add(Bookmarks.Mark(System.currentTimeMillis(), s.lastKhmer, s.lastSource, s.lang))
        flashNotice(getString(R.string.bookmarked))
        publish()
    }

    private fun setOverlayHidden(hidden: Boolean) {
        if (!running) return
        AppState.update { it.copy(overlayHidden = hidden) }
        if (hidden) { overlay?.remove(); overlay = null }
        else if (prefs.overlay && android.provider.Settings.canDrawOverlays(this) && overlay == null) overlay = Overlay(this, prefs, keepScreenOn = source == "media" && Build.VERSION.SDK_INT >= 35).also { it.show() }
        publish()
    }

    private fun setPaused(p: Boolean, reason: String = "") {
        if (!running || paused == p) return
        paused = p
        gemini?.setPaused(p)
        if (p) { pipeline?.silence(); synchronized(pending) { pending.clear() } } else resetChunker = true
        // a reason belongs to the automatic pause it explains; a pause by hand or a resume clears it
        AppState.update { it.copy(pauseReason = if (p) reason else "") }
        synchronized(holdLock) { holdLock.notifyAll() }
        applyFocus(); publishLag(); publish()
    }

    /** A setting changed while running. */
    private fun refresh() {
        if (!running) { stopSelf(); return }
        applyFocus()
        val want = prefs.overlay && android.provider.Settings.canDrawOverlays(this) && !AppState.snapshot.overlayHidden
        if (want && overlay == null) overlay = Overlay(this, prefs, keepScreenOn = source == "media" && Build.VERSION.SDK_INT >= 35).also { it.show() }
        if (!want) { overlay?.remove(); overlay = null }
        overlay?.refresh()
        syncSubtitleWindow()
        publish()
    }

    /** 3.9: the floating subtitle window exists while Live media runs with it switched on, subtitles in the output and the permission granted. */
    private fun syncSubtitleWindow() {
        val want = running && source == "media" && prefs.subWindow && Output.shows(prefs.liveOutput) && android.provider.Settings.canDrawOverlays(this)
        if (want && subtitleWin == null) subtitleWin = SubtitleOverlay(this, prefs, subs).also { it.show() }
        if (!want) { subtitleWin?.remove(); subtitleWin = null }
        subtitleWin?.refresh()
        LiveMetrics.subtitleWindow = subtitleWin?.showing == true
    }

    private fun status(): Status = when {
        !running -> Status.IDLE
        paused -> Status.PAUSED
        inCall -> Status.CALL
        down == "offline" -> Status.OFFLINE
        down == "waiting" -> Status.WAITING
        down == "reconnecting" -> Status.RECONNECTING
        down == "unreachable" -> Status.UNREACHABLE
        down == "service" -> Status.SERVICE
        pipeline == null -> Status.STARTING
        speaking || synchronized(pending) { pending.isNotEmpty() } -> Status.TRANSLATING
        else -> Status.LISTENING
    }

    private fun publish() {
        val st = status()
        AppState.update { it.copy(status = st, waitUntil = if (st == Status.WAITING || st == Status.SERVICE || st == Status.UNREACHABLE || st == Status.OFFLINE) waitUntil else 0L) }
        val snap = AppState.snapshot
        val key = Triple(st, snap.lastKhmer + "\u0000" + snap.pauseReason, snap.overlayHidden)
        if (key != lastNotified && running) {
            lastNotified = key
            try { getSystemService(NotificationManager::class.java).notify(Notifications.ID_MEDIA, notification(st)) } catch (_: Exception) { }
        }
    }

    /** 3.6.1: the translation is interrupted (no network, a free service's short limit, Gemini reconnecting). It goes on by itself. */
    private fun setDown(kind: String, until: Long = 0L) {
        if (!running) return
        val was = down
        down = kind; waitUntil = until
        val why = when (kind) { "offline" -> "no internet"; "waiting" -> "free service limit"; "unreachable" -> "server unreachable"; "service" -> "service trouble"; else -> "Gemini reconnecting" }
        if (LiveMetrics.continuity.down(why) || was != kind) outages.add("down", why + (LiveMetrics.lastError?.let { e -> if (e.status > 0) " (HTTP ${e.status} ${e.code})" else if (e.code.isNotEmpty() && kind != "waiting") " (${e.code})" else "" } ?: ""), LiveMetrics.lastError?.status ?: 0)
        LiveMetrics.downCause = when (kind) { "waiting" -> "rate_limit"; "reconnecting" -> "gemini"; "service" -> LiveMetrics.lastError?.cause?.takeIf { it == "server" || it == "provider" } ?: "provider"; else -> kind }
        if (kind != was) when (kind) {
            "waiting" -> flashNotice(getString(R.string.m_waiting_limit))
            "offline" -> flashNotice(getString(R.string.m_offline_wait))
            "unreachable" -> flashNotice(getString(R.string.m_unreachable))
            "service" -> flashNotice(getString(R.string.m_service_wait))
        }
        publish()
    }

    /** It works again: say so once (never silently "translating" while it was not, never silently back either). */
    private fun setUp(quiet: Boolean = false) {
        if (down.isEmpty()) return
        down = ""; waitUntil = 0L; LiveMetrics.downCause = ""
        val ms = LiveMetrics.continuity.up()
        if (ms != null) outages.add("up", "recovered", durMs = ms)
        if (ms != null && !quiet) flashNotice(getString(R.string.m_resumed))
        publish()
    }

    private fun networkUp(): Boolean = try {
        val cm = getSystemService(android.net.ConnectivityManager::class.java)
        cm.getNetworkCapabilities(cm.activeNetwork)?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET) == true
    } catch (_: Exception) { true }

    /**
     * 4.1.1: Android's own verdict on the active network: true = it checked that the internet works (VALIDATED),
     * false = no network or not validated, null = unknown. Also records the network type for Diagnostics.
     */
    private fun networkValidated(): Boolean? = try {
        val cm = getSystemService(android.net.ConnectivityManager::class.java)
        val caps = cm.getNetworkCapabilities(cm.activeNetwork)
        LiveMetrics.netType = NetFacts.type(caps)
        LiveMetrics.netMetered = cm.isActiveNetworkMetered
        val v = caps?.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED) == true
        LiveMetrics.netValidated = v
        v
    } catch (_: Exception) { null }

    @Volatile private var netChanged = false

    /** 4.1.1: Wi-Fi ↔ mobile, lost, back: try again at once instead of waiting out a back-off. Only while a session runs. */
    private fun watchNetwork(on: Boolean) {
        val cm = try { getSystemService(android.net.ConnectivityManager::class.java) } catch (_: Exception) { null } ?: return
        if (on && netCallback == null) {
            val cb = object : android.net.ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: android.net.Network) = changed("network available")
                override fun onLost(network: android.net.Network) = changed("network lost")
                override fun onCapabilitiesChanged(network: android.net.Network, caps: android.net.NetworkCapabilities) {
                    val v = caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                    if (v != LiveMetrics.netValidated || NetFacts.type(caps) != LiveMetrics.netType) changed("network ${NetFacts.type(caps)}${if (v) " validated" else ""}")
                }
            }
            try { cm.registerDefaultNetworkCallback(cb); netCallback = cb } catch (e: Exception) { Log.w(TAG, "network callback", e) }
        } else if (!on) {
            netCallback?.let { try { cm.unregisterNetworkCallback(it) } catch (_: Exception) { } }
            netCallback = null
        }
    }

    private fun changed(what: String) {
        if (!running) return
        reach.invalidate()
        networkValidated()
        if (down.isNotEmpty()) outages.add("network", what)
        pipeline?.networkChanged()
        netChanged = true
        synchronized(startLock) { startLock.notifyAll() }
    }

    /** 4.1.1: show an interruption with its real cause (any thread). */
    private fun down(cause: NetCause, until: Long, e: Throwable?) {
        if (e != null && LiveMetrics.lastError == null) LiveMetrics.failure(e, cause)
        LiveMetrics.backendReachable = reach.lastReachable; LiveMetrics.backendPingMs = reach.lastPingMs; LiveMetrics.backendCheckedAt = reach.checkedAt
        val kind = when (cause) {
            NetCause.OFFLINE -> "offline"
            NetCause.UNREACHABLE -> "unreachable"
            NetCause.RATE_LIMIT -> "waiting"
            else -> "service"
        }
        main.post { if (running) setDown(kind, until) }
    }

    /** 4.1.1: long silence → give the wake lock back (low-power waiting); sound again → take it at once. */
    private fun lowPower(on: Boolean) {
        LiveMetrics.lowPower = on
        holdLocks(!on)
        outages.add(if (on) "quiet" else "sound", if (on) "low-power waiting for sound" else "sound again")
    }

    private fun screenLocked(): Boolean = try {
        !getSystemService(android.os.PowerManager::class.java).isInteractive || getSystemService(android.app.KeyguardManager::class.java).isKeyguardLocked
    } catch (_: Exception) { false }

    /**
     * 3.6.1: a partial wake lock and a Wi-Fi lock for the length of the session, so the processor and Wi-Fi do not
     * sleep under the capture during a film with the screen off. Released when the session ends, whatever the reason.
     */
    @android.annotation.SuppressLint("WakelockTimeout")
    @Synchronized private fun holdLocks(on: Boolean) {
        try {
            if (on) {
                if (!running) return
                // 4.1.1: taken again while held = its 12-hour safety timeout starts again (a session may run longer)
                wakeLock?.let { if (it.isHeld) it.acquire(12 * 60 * 60_000L) }
                if (wakeLock == null) wakeLock = getSystemService(android.os.PowerManager::class.java)
                    .newWakeLock(android.os.PowerManager.PARTIAL_WAKE_LOCK, "KhmerLive:live-media").apply { setReferenceCounted(false); acquire(12 * 60 * 60_000L) }
                // Android 14+ ignores this mode (Wi-Fi no longer sleeps under active traffic); older versions honour it
                if (wifiLock == null && Build.VERSION.SDK_INT < 34) wifiLock = (applicationContext.getSystemService(android.net.wifi.WifiManager::class.java))
                    ?.createWifiLock(@Suppress("DEPRECATION") android.net.wifi.WifiManager.WIFI_MODE_FULL_HIGH_PERF, "KhmerLive:live-media")
                    ?.apply { setReferenceCounted(false); acquire() }
            } else {
                wakeLock?.let { if (it.isHeld) it.release() }; wakeLock = null
                wifiLock?.let { if (it.isHeld) it.release() }; wifiLock = null
            }
        } catch (e: Exception) { Log.w(TAG, "locks", e) }
    }

    private fun end(message: String, notify: Boolean = false, reason: String = "error") {
        if (!running && sessionThread == null) { holdLocks(false); AppState.sessionEnded(message, reason); stopForegroundCompat(); stopSelf(); return }
        // 3.6.1: how and after how long the session ended, kept for Diagnostics (and across a restart of the app)
        val endedAt = System.currentTimeMillis()
        LiveMetrics.endReason = reason; LiveMetrics.endedAt = endedAt
        LiveMetrics.continuity.note("ended: $reason")
        if (sessionStartedAt > 0) prefs.lastSessionEnd = Continuity.endLine(reason, endedAt, (endedAt - sessionStartedAt) / 1000)
        if (running) outages.add("end", reason, durMs = if (sessionStartedAt > 0) endedAt - sessionStartedAt else 0)
        LiveMetrics.fgs = false; LiveMetrics.lowPower = false
        watchNetwork(false)
        holdLocks(false)
        running = false
        synchronized(holdLock) { holdLock.notifyAll() }
        synchronized(startLock) { startLock.notifyAll() }
        watchOutput(false)
        sessionThread?.interrupt(); captureThread?.interrupt()
        timer?.shutdownNow(); timer = null
        val pipe = pipeline; pipeline = null
        val gem = gemini; gemini = null
        val cap = captureThread; captureThread = null; sessionThread = null
        focus.release() // always given back (FocusController.release abandons unconditionally)
        overlay?.remove(); overlay = null
        subtitleWin?.remove(); subtitleWin = null; subs.clear(); LiveMetrics.subtitleWindow = false
        try { projection?.stop() } catch (_: Exception) { }
        projection = null
        // tear down off the main thread; the last usage report goes out if the connection allows
        val az = azure; val dev = device; val pl = player; val rec = activeRecord
        // 4.2: the session's kept audio goes with the session (memory only, never written anywhere)
        voiceRouter?.close(); voiceRouter = null; voiceLostNoted = false
        azure = null; device = null; player = null; chunker = null
        Thread({
            try {
                cap?.join(1500)
                // a read that never returns would keep the capture open: stopping the recorder releases it
                if (cap?.isAlive == true) { try { rec?.stop() } catch (_: Exception) { }; cap.join(1500) }
            } catch (_: InterruptedException) { }
            val gemSeconds = gem?.takeSeconds() ?: 0.0
            gem?.close()
            pipe?.close()
            az?.close(); dev?.close(); pl?.release()
            var firstReport = true
            if (tokens.get() != null) meter.flush { r -> api.usage(r.listenSeconds, r.azureChars, if (firstReport) gemSeconds else 0.0, r.azureRes, r.voiceChars, r.switches); firstReport = false }
        }, "kl-teardown").start()
        lastNotified = null
        AppState.sessionEnded(message, reason)
        stopForegroundCompat()
        if (notify && message.isNotEmpty()) {
            // the user is probably in another app: say why the Khmer voice went quiet
            try { getSystemService(NotificationManager::class.java).notify(Notifications.ID_STOPPED, Notifications.stopped(this, message, canContinue = reason == "screen_locked" || reason == "projection_ended")) } catch (_: Exception) { }
        }
        stopSelf()
    }

    private fun stopForegroundCompat() { try { stopForeground(STOP_FOREGROUND_REMOVE) } catch (_: Exception) { } }

    override fun onDestroy() {
        if (running) end("", reason = "system")
        holdLocks(false)
        super.onDestroy()
    }

    // ---- notification -----------------------------------------------------------------------------

    private fun notification(st: Status): Notification =
        Notifications.media(this, st, AppState.snapshot.lastKhmer, AppState.snapshot.overlayHidden,
            if (st == Status.PAUSED) AppState.snapshot.pauseReason else "")

    companion object {
        private const val TAG = "KhmerLive"
        const val ACTION_START = "com.chandyhack.khmerlive.START"
        const val ACTION_STOP = "com.chandyhack.khmerlive.STOP"
        const val ACTION_PAUSE = "com.chandyhack.khmerlive.PAUSE"
        const val ACTION_RESUME = "com.chandyhack.khmerlive.RESUME"
        const val ACTION_REFRESH = "com.chandyhack.khmerlive.REFRESH"
        const val ACTION_SKIP = "com.chandyhack.khmerlive.SKIP"
        const val ACTION_CATCH_UP = "com.chandyhack.khmerlive.CATCH_UP"
        const val ACTION_REPLAY = "com.chandyhack.khmerlive.REPLAY"
        const val ACTION_REPLAY_LINE = "com.chandyhack.khmerlive.REPLAY_LINE"
        /** 3.9: the transcript line ACTION_REPLAY_LINE speaks (set by the bridge just before it sends the action) */
        @Volatile var replayLineId = 0
        const val ACTION_BOOKMARK = "com.chandyhack.khmerlive.BOOKMARK"
        const val ACTION_SHOW_OVERLAY = "com.chandyhack.khmerlive.SHOW_OVERLAY"
        const val ACTION_HIDE_OVERLAY = "com.chandyhack.khmerlive.HIDE_OVERLAY"
        const val EXTRA_SOURCE = "source"
        const val EXTRA_CODE = "code"
        const val EXTRA_DATA = "data"

        fun errorText(ctx: Context, k: ErrorMessages.Key): String = ctx.getString(when (k) {
            ErrorMessages.Key.UNAUTHORIZED -> R.string.m_unauthorized
            ErrorMessages.Key.FREE_EXHAUSTED -> R.string.m_free_exhausted
            ErrorMessages.Key.LIMIT_REACHED -> R.string.m_limit_reached
            ErrorMessages.Key.NOT_APPROVED -> R.string.m_not_approved
            ErrorMessages.Key.HTTPS -> R.string.m_https
            ErrorMessages.Key.UNAVAILABLE -> R.string.m_unavailable
            ErrorMessages.Key.SERVICE_RETRYING -> R.string.m_service_retrying
            ErrorMessages.Key.SERVICE_STOPPED -> R.string.m_service_stopped
        })

        /** 4.2: a provider's name for the notice (Khmer / English from the resources). */
        fun providerName(ctx: Context, id: String): String = when (id) {
            "azure" -> "Azure"; "gemini" -> "Gemini"; "device" -> ctx.getString(R.string.v_provider_device); else -> id
        }

        /** 4.2: the one notice of a switch: names both providers and the reason class (quota / limit / outage / not set up / back). */
        fun voiceSwitchText(ctx: Context, from: String, to: String, why: VoiceRouter.SwitchReason): String = ctx.getString(when (why) {
            VoiceRouter.SwitchReason.QUOTA -> R.string.v_switch_quota
            VoiceRouter.SwitchReason.LIMIT -> R.string.v_switch_limit
            VoiceRouter.SwitchReason.OUTAGE -> R.string.v_switch_outage
            VoiceRouter.SwitchReason.NOT_SET_UP -> R.string.v_switch_not_set_up
            VoiceRouter.SwitchReason.BACK -> R.string.v_switch_back
        }, providerName(ctx, from), providerName(ctx, to))

        fun statusText(ctx: Context, st: Status): String = ctx.getString(when (st) {
            Status.IDLE -> R.string.st_idle; Status.STARTING -> R.string.st_starting; Status.LISTENING -> R.string.st_listening
            Status.TRANSLATING -> R.string.st_translating; Status.PAUSED -> R.string.st_paused; Status.CALL -> R.string.st_call
            Status.RECONNECTING -> R.string.st_reconnecting; Status.OFFLINE -> R.string.st_offline; Status.WAITING -> R.string.st_waiting
            Status.UNREACHABLE -> R.string.st_unreachable; Status.SERVICE -> R.string.st_service
        })

        /** Start (from the visible activity, after the capture dialog was accepted for the phone-audio source). */
        fun start(ctx: Context, source: String, resultCode: Int = 0, data: Intent? = null) {
            val i = Intent(ctx, TranslateService::class.java).setAction(ACTION_START).putExtra(EXTRA_SOURCE, source).putExtra(EXTRA_CODE, resultCode)
            if (data != null) i.putExtra(EXTRA_DATA, data)
            ctx.startForegroundService(i)
        }

        /** Pause / resume / stop / refresh / skip / replay / bookmark. Only meaningful while the service is running. */
        fun send(ctx: Context, action: String) {
            if (!AppState.snapshot.running) return
            try { ctx.startService(Intent(ctx, TranslateService::class.java).setAction(action)) } catch (_: Exception) { }
        }
    }
}
