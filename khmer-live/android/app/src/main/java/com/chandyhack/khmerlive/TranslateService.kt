package com.chandyhack.khmerlive

import android.Manifest
import android.app.Activity
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFormat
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
import com.chandyhack.khmerlive.core.ApiClient
import com.chandyhack.khmerlive.core.ApiException
import com.chandyhack.khmerlive.core.AzureTokenCache
import com.chandyhack.khmerlive.core.Pace
import com.chandyhack.khmerlive.core.Pcm
import com.chandyhack.khmerlive.core.Pipeline
import com.chandyhack.khmerlive.core.RecordingChunker
import com.chandyhack.khmerlive.core.SessionInfo
import com.chandyhack.khmerlive.core.SilenceWatch
import com.chandyhack.khmerlive.core.TransitionDetector
import com.chandyhack.khmerlive.core.UsageMeter
import com.chandyhack.khmerlive.core.VoiceChain
import com.chandyhack.khmerlive.core.VoiceEngine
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
    @Volatile private var offline = false
    @Volatile private var speaking = false
    @Volatile private var resetChunker = false
    private val pending = HashSet<Int>()

    private var source = "media"
    private var projection: MediaProjection? = null
    private var pipeline: Pipeline? = null
    private var chunker: RecordingChunker? = null
    private var player: PcmPlayer? = null
    private var azure: AzureVoiceEngine? = null
    private var device: DeviceVoiceEngine? = null
    private var overlay: Overlay? = null
    private var sessionThread: Thread? = null
    private var captureThread: Thread? = null
    @Volatile private var activeRecord: AudioRecord? = null
    private var timer: ScheduledExecutorService? = null
    private val meter = UsageMeter()
    private var lastStatus: Status? = null

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Prefs.localized(base))
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onCreate() {
        super.onCreate()
        prefs = Prefs(this); tokens = TokenStore(this)
        api = ApiClient({ prefs.baseUrl }, { tokens.get() }, { prefs.spend })
        voiceAttrs = voiceAttributes(prefs)
        focus = FocusController(this, voiceAttrs)
        val nm = getSystemService(NotificationManager::class.java)
        nm.createNotificationChannel(NotificationChannel(CH_RUN, getString(R.string.n_channel), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) })
        nm.createNotificationChannel(NotificationChannel(CH_INFO, getString(R.string.n_info_channel), NotificationManager.IMPORTANCE_DEFAULT))
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> begin(intent)
            ACTION_PAUSE -> setPaused(true)
            ACTION_RESUME -> setPaused(false)
            ACTION_REFRESH -> refresh()
            ACTION_STOP -> end("")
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
        AppState.update { AppState.Snapshot(status = Status.STARTING, paceSeconds = Pace.of(prefs.pace).max) }
        // Android 14+: the foreground service of type mediaProjection may only start after the user
        // accepted the capture dialog (the activity did that), and before getMediaProjection().
        try {
            when {
                source == "media" -> startForeground(NOTIF_ID, notification(Status.STARTING), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION or micTypeIfAllowed())
                Build.VERSION.SDK_INT >= 30 -> startForeground(NOTIF_ID, notification(Status.STARTING), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
                else -> startForeground(NOTIF_ID, notification(Status.STARTING)) // Android 10 has no microphone type yet
            }
        } catch (e: Exception) {
            Log.w(TAG, "startForeground failed", e)
            AppState.sessionEnded(getString(R.string.m_start_failed)); stopSelf(); return
        }
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { end(getString(R.string.perm_audio_needed)); return }
        running = true; paused = false; offline = false; inCall = false; speaking = false
        synchronized(pending) { pending.clear() }

        if (source == "media") {
            val data: Intent? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(EXTRA_DATA, Intent::class.java) else @Suppress("DEPRECATION") intent.getParcelableExtra(EXTRA_DATA)
            val mp = try {
                if (data == null) null else getSystemService(MediaProjectionManager::class.java).getMediaProjection(intent.getIntExtra(EXTRA_CODE, Activity.RESULT_CANCELED), data)
            } catch (e: Exception) { Log.w(TAG, "getMediaProjection failed", e); null }
            if (mp == null) { end(getString(R.string.m_capture_failed)); return }
            // Android ends the projection itself in several cases (another capture starts, the user
            // taps the system "stop sharing" chip, on recent versions also when the screen locks).
            mp.registerCallback(object : MediaProjection.Callback() {
                override fun onStop() { if (running) end(getString(R.string.m_projection_ended), notify = true) }
            }, main)
            projection = mp
        }
        if (prefs.overlay && android.provider.Settings.canDrawOverlays(this)) overlay = Overlay(this, prefs).also { it.show() }
        sessionThread = Thread({ runSession() }, "kl-session").also { it.start() }
        publish()
    }

    /** Type microphone as well when it may be used: keeps recording allowed whatever the Android version requires. */
    private fun micTypeIfAllowed(): Int =
        if (Build.VERSION.SDK_INT >= 30 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0

    private fun runSession() {
        // 1. the server decides the engines; keep trying while there is no connection
        var info: SessionInfo? = null
        var wait = 1000L
        while (running && info == null) {
            try { info = api.session() } catch (e: ApiException) { fatal(e); return } catch (e: IOException) {
                offline = true; publish()
                try { Thread.sleep(wait) } catch (_: InterruptedException) { return }
                wait = minOf(30_000L, wait * 2)
            } catch (e: Exception) { Log.w(TAG, "session", e); end(getString(R.string.no_internet)); return }
        }
        if (!running || info == null) return
        offline = false
        // A server without real services answers "simulated": this app has no mock engines and never invents a translation.
        if (info.simulated || info.stt == "demo" || info.translate == "demo") { end(getString(R.string.m_simulated)); return }

        // 2. voice engines, in the order the server gave; the phone drops what it cannot do
        val engines = ArrayList<VoiceEngine>()
        val p = PcmPlayer(voiceAttrs) { prefs.volume }.also { player = it }
        for (name in info.tts) when (name) {
            "azure" -> engines.add(AzureVoiceEngine(AzureTokenCache({ api.azureToken() }), info.azureRegion, { if (prefs.voice == "male") info.voiceMale else info.voiceFemale }, meter, p).also { azure = it })
            "device" -> DeviceVoiceEngine(this, voiceAttrs) { prefs.volume }.let { d -> device = d; if (d.available()) engines.add(d) }
        }
        val chain = VoiceChain(engines) { from, to, why ->
            val quota = why == "free_exhausted" || why == "limit_reached"
            val msg = when {
                from == "azure" && to == "device" -> getString(if (quota) R.string.v_quota_device else R.string.v_failed_device)
                from == "azure" -> getString(if (quota) R.string.v_quota_none else R.string.v_failed_none)
                else -> getString(R.string.v_failed_none)
            }
            AppState.update { it.copy(voiceEngine = to, voiceKnown = true, message = msg) }
        }
        AppState.update { it.copy(voiceEngine = chain.current(), voiceKnown = true, message = if (engines.isEmpty()) getString(R.string.v_none) else it.message) }

        // 3. the pipeline
        val pipe = Pipeline(api, chain, events, Pipeline.Options(
            userRate = { prefs.speed / 100.0 }, dropAllowed = { source == "media" }, spellNumbers = { info.spellNumbers },
        ))
        pipeline = pipe
        // playback capture is digital and may be ducked while the Khmer voice speaks: a lower "sound" threshold than for a microphone
        val ch = RecordingChunker({ Pace.of(prefs.pace) }, if (source == "media") 0.002 else 0.008) { pipe.submit(it) }
        chunker = ch
        timer = Executors.newSingleThreadScheduledExecutor().also {
            it.scheduleWithFixedDelay({ reportUsage() }, 20, 20, TimeUnit.SECONDS)
        }
        main.post {
            // back on the main thread, where stop is handled: if Stop came in meanwhile, undo what was just built
            if (!running || pipeline !== pipe) {
                pipe.close(); timer?.shutdownNow(); timer = null
                azure?.close(); device?.close(); player?.release()
                azure = null; device = null; player = null; chunker = null; pipeline = null
                return@post
            }
            captureThread = Thread({ capture(pipe, ch) }, "kl-capture").also { it.start() }
            publish()
        }
    }

    // ---- capture ----------------------------------------------------------------------------------

    private fun newRecord(): AudioRecord {
        val format = AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(Pcm.RATE).setChannelMask(AudioFormat.CHANNEL_IN_MONO).build()
        val size = maxOf(AudioRecord.getMinBufferSize(Pcm.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT), Pcm.BYTES_PER_SEC)
        val b = AudioRecord.Builder().setAudioFormat(format).setBufferSizeInBytes(size)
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
                    Thread.sleep(200)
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
                var got = 0
                while (got < frame.size && running) {
                    val r = record.read(frame, got, frame.size - got)
                    if (r < 0) throw IOException("AudioRecord.read $r")
                    got += r
                }
                if (!running) break
                if (++n % 10 == 0 && focus.inCall()) { inCall = true; pipe.silence(); publish(); continue }
                // Half-duplex guard, where the Khmer voice could come back in: the microphone next to a
                // loudspeaker; and the phone's own text-to-speech (another app's uid, so not excluded from
                // playback capture) when it is played with the MEDIA usage.
                if (speaking && ((source == "mic" && !focus.headphones()) ||
                        (source == "media" && prefs.voiceChannel == "media" && AppState.snapshot.voiceEngine == "device"))) frame.fill(0)
                val rms = Pcm.rms(frame)
                if (source == "media") {
                    val h = silence.feed(rms, focus.mediaActive())
                    if (h != hint) {
                        hint = h
                        val text = when (h) { SilenceWatch.Hint.BLOCKED -> getString(R.string.hint_blocked); SilenceWatch.Hint.QUIET -> getString(R.string.hint_quiet); else -> "" }
                        AppState.update { it.copy(hint = text) }
                    }
                    if (prefs.detectTransitions) detector.feed(frame)?.let { t ->
                        // a new clip began: forget the audio, the queued speech and the context of the previous one
                        ch.keepTail(t.boundaryAgoMs * Pcm.BYTES_PER_SEC / 1000)
                        pipe.transition()
                        synchronized(pending) { pending.clear() }
                        flashNotice(getString(R.string.new_clip))
                        publish()
                        null
                    }
                }
                if (rms >= 0.0008) meter.addListen(0.1)
                ch.write(frame)
            }
        } catch (_: InterruptedException) {
        } catch (e: Exception) {
            Log.w(TAG, "capture failed", e)
            if (running) main.post { end(getString(R.string.m_capture_failed), notify = true) }
        } finally {
            activeRecord = null
            try { record?.stop() } catch (_: Exception) { }
            try { record?.release() } catch (_: Exception) { }
        }
    }

    // ---- pipeline events --------------------------------------------------------------------------

    private val events = object : Pipeline.Events {
        override fun onHeard(id: Int, text: String, lang: String) { synchronized(pending) { pending.add(id) }; AppState.heard(id, text, lang); publish() }
        override fun onTranslated(id: Int, khmer: String) { synchronized(pending) { pending.remove(id) }; AppState.translated(id, khmer); publish() }
        override fun onTranslateFailed(id: Int, source: String) { synchronized(pending) { pending.remove(id) }; AppState.failed(id); publish() }
        override fun onAudioSkipped(id: Int, reason: String) { if (reason == "catch_up" || reason == "slow_network") flashNotice(getString(R.string.skipped_note)) }
        override fun onOnline(online: Boolean) { offline = !online; publish() }
        override fun onSpeaking(speaking: Boolean) { this@TranslateService.speaking = speaking; applyFocus(); publish() }
        override fun onRemaining(requests: Int, source: String?) = AppState.update { it.copy(remainingRequests = requests, remainingSource = source) }
        override fun onStretch(stretch: Double) { chunker?.stretch = stretch; AppState.update { it.copy(paceSeconds = minOf(25.0, Pace.of(prefs.pace).max * stretch)) } }
        override fun onFatal(e: ApiException) = fatal(e)
    }

    private fun fatal(e: ApiException) {
        val reset = if (e.resetAt > 0) "\n" + getString(R.string.m_reset_at, DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(e.resetAt * 1000))) else ""
        val msg = when {
            e.unauthorized -> { tokens.clear(); getString(R.string.m_unauthorized) }
            // free allowance spent: stop and say so, with the time it comes back. Nothing paid is tried.
            e.code == "free_exhausted" -> getString(R.string.m_free_exhausted) + reset
            e.code == "limit_reached" -> getString(R.string.m_limit_reached) + reset
            e.code == "not_approved" -> getString(R.string.m_not_approved)
            e.code == "https_required" -> getString(R.string.m_https)
            e.code == "provider_unavailable" -> getString(R.string.m_unavailable)
            else -> getString(R.string.m_free_exhausted) + reset
        }
        main.post { end(msg, notify = true) }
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
        meter.flush { listen, chars -> api.usage(listen, chars) }
    }

    // ---- pause / settings / stop --------------------------------------------------------------------

    private fun setPaused(p: Boolean) {
        if (!running || paused == p) return
        paused = p
        if (p) { pipeline?.silence(); synchronized(pending) { pending.clear() } } else resetChunker = true
        applyFocus(); publish()
    }

    /** A setting changed while running. */
    private fun refresh() {
        if (!running) { stopSelf(); return }
        applyFocus()
        val want = prefs.overlay && android.provider.Settings.canDrawOverlays(this)
        if (want && overlay == null) overlay = Overlay(this, prefs).also { it.show() }
        if (!want) { overlay?.remove(); overlay = null }
        overlay?.refresh()
        publish()
    }

    private fun status(): Status = when {
        !running -> Status.IDLE
        paused -> Status.PAUSED
        inCall -> Status.CALL
        offline -> Status.RECONNECTING
        pipeline == null -> Status.STARTING
        speaking || synchronized(pending) { pending.isNotEmpty() } -> Status.TRANSLATING
        else -> Status.LISTENING
    }

    private fun publish() {
        val st = status()
        AppState.update { it.copy(status = st) }
        if (st != lastStatus && running) {
            lastStatus = st
            getSystemService(NotificationManager::class.java).notify(NOTIF_ID, notification(st))
        }
    }

    private fun end(message: String, notify: Boolean = false) {
        if (!running && sessionThread == null) { AppState.sessionEnded(message); stopForegroundCompat(); stopSelf(); return }
        running = false
        sessionThread?.interrupt(); captureThread?.interrupt()
        timer?.shutdownNow(); timer = null
        val pipe = pipeline; pipeline = null
        val cap = captureThread; captureThread = null; sessionThread = null
        focus.release()
        overlay?.remove(); overlay = null
        try { projection?.stop() } catch (_: Exception) { }
        projection = null
        // tear down off the main thread; the last usage report goes out if the connection allows
        val az = azure; val dev = device; val pl = player; val rec = activeRecord
        azure = null; device = null; player = null; chunker = null
        Thread({
            try {
                cap?.join(1500)
                // a read that never returns would keep the capture open: stopping the recorder releases it
                if (cap?.isAlive == true) { try { rec?.stop() } catch (_: Exception) { }; cap.join(1500) }
            } catch (_: InterruptedException) { }
            pipe?.close()
            az?.close(); dev?.close(); pl?.release()
            if (tokens.get() != null) meter.flush { listen, chars -> api.usage(listen, chars) }
        }, "kl-teardown").start()
        lastStatus = null
        AppState.sessionEnded(message)
        stopForegroundCompat()
        if (notify && message.isNotEmpty()) {
            // the user is probably in another app: say why the Khmer voice went quiet
            val n = Notification.Builder(this, CH_INFO).setSmallIcon(R.drawable.ic_stat).setContentTitle(getString(R.string.n_stopped_title))
                .setContentText(message).setStyle(Notification.BigTextStyle().bigText(message)).setAutoCancel(true).setContentIntent(openApp()).build()
            try { getSystemService(NotificationManager::class.java).notify(NOTIF_STOPPED, n) } catch (_: Exception) { }
        }
        stopSelf()
    }

    private fun stopForegroundCompat() { try { stopForeground(STOP_FOREGROUND_REMOVE) } catch (_: Exception) { } }

    override fun onDestroy() {
        if (running) end("")
        super.onDestroy()
    }

    // ---- notification -----------------------------------------------------------------------------

    private fun openApp(): PendingIntent = PendingIntent.getActivity(this, 0,
        Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun action(action: String, req: Int): PendingIntent = PendingIntent.getService(this, req,
        Intent(this, TranslateService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun notification(st: Status): Notification {
        val title = statusText(this, st)
        val b = Notification.Builder(this, CH_RUN)
            .setSmallIcon(R.drawable.ic_stat).setContentTitle(title).setContentText(getString(R.string.n_text))
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setContentIntent(openApp())
            .setCategory(Notification.CATEGORY_SERVICE).setColor(getColor(R.color.emerald))
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        if (st == Status.PAUSED) b.addAction(Notification.Action.Builder(null, getString(R.string.resume), action(ACTION_RESUME, 2)).build())
        else b.addAction(Notification.Action.Builder(null, getString(R.string.pause), action(ACTION_PAUSE, 1)).build())
        b.addAction(Notification.Action.Builder(null, getString(R.string.stop), action(ACTION_STOP, 3)).build())
        return b.build()
    }

    companion object {
        private const val TAG = "KhmerLive"
        const val ACTION_START = "com.chandyhack.khmerlive.START"
        const val ACTION_STOP = "com.chandyhack.khmerlive.STOP"
        const val ACTION_PAUSE = "com.chandyhack.khmerlive.PAUSE"
        const val ACTION_RESUME = "com.chandyhack.khmerlive.RESUME"
        const val ACTION_REFRESH = "com.chandyhack.khmerlive.REFRESH"
        const val EXTRA_SOURCE = "source"
        const val EXTRA_CODE = "code"
        const val EXTRA_DATA = "data"
        private const val CH_RUN = "translate"
        private const val CH_INFO = "info"
        private const val NOTIF_ID = 1
        private const val NOTIF_STOPPED = 2

        fun statusText(ctx: Context, st: Status): String = ctx.getString(when (st) {
            Status.IDLE -> R.string.st_idle; Status.STARTING -> R.string.st_starting; Status.LISTENING -> R.string.st_listening
            Status.TRANSLATING -> R.string.st_translating; Status.PAUSED -> R.string.st_paused; Status.CALL -> R.string.st_call
            Status.RECONNECTING -> R.string.st_reconnecting
        })

        /** Start (from the visible activity, after the capture dialog was accepted for the phone-audio source). */
        fun start(ctx: Context, source: String, resultCode: Int = 0, data: Intent? = null) {
            val i = Intent(ctx, TranslateService::class.java).setAction(ACTION_START).putExtra(EXTRA_SOURCE, source).putExtra(EXTRA_CODE, resultCode)
            if (data != null) i.putExtra(EXTRA_DATA, data)
            ctx.startForegroundService(i)
        }

        /** Pause / resume / stop / refresh. Only meaningful while the service is running. */
        fun send(ctx: Context, action: String) {
            if (!AppState.snapshot.running) return
            try { ctx.startService(Intent(ctx, TranslateService::class.java).setAction(action)) } catch (_: Exception) { }
        }
    }
}
