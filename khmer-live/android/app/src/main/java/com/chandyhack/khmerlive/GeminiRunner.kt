package com.chandyhack.khmerlive

import com.chandyhack.khmerlive.core.ApiClient
import com.chandyhack.khmerlive.core.CancelToken
import com.chandyhack.khmerlive.core.LiveEvent
import com.chandyhack.khmerlive.core.LiveLoop
import com.chandyhack.khmerlive.core.LiveMetrics
import com.chandyhack.khmerlive.core.LiveSession
import com.chandyhack.khmerlive.core.LiveStop
import com.chandyhack.khmerlive.core.OkLiveSocket
import com.chandyhack.khmerlive.core.TranscriptAssembler
import okhttp3.OkHttpClient
import java.util.concurrent.Executors
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/**
 * Gemini Live inside the Android capture service (3.5, EXPERIMENTAL). The captured internal sound goes to
 * Google's speech-to-speech model with a single-use token from the server; Google's Khmer voice comes back and
 * is played by the SAME [PcmPlayer] as every other voice (own uid: the capture never hears it; normalisation,
 * boost and limiter apply; ducking follows [Callbacks.onSpeaking]). Never run against the real service or on a
 * device in the build environment.
 */
class GeminiRunner(api: ApiClient, private val player: PcmPlayer, private val cb: Callbacks, private val online: () -> Boolean = { true }, private val match: () -> String = { "" }) {
    interface Callbacks {
        fun onLine(id: Int, source: String, khmer: String, lang: String, done: Boolean)
        fun onSpeaking(speaking: Boolean)
        /** "connecting" | "live" | "reconnecting" | "offline" (no network, waiting) | "idle" (no sound for a while; reopened when sound returns) */
        fun onState(state: String)
        /** the engine cannot continue: the service goes on with Standard and says why */
        fun onStop(why: LiveStop, resetAt: Long, detail: String)
    }

    private val exec = Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "kl-gemini").apply { isDaemon = true } }
    private val loop = object : LiveLoop {
        override fun post(fn: () -> Unit) { try { exec.execute { try { fn() } catch (e: Exception) { android.util.Log.w("KhmerLive", "gemini", e) } } } catch (_: Exception) { } }
        override fun postDelayed(ms: Long, fn: () -> Unit): () -> Unit {
            val f = try { exec.schedule({ try { fn() } catch (e: Exception) { android.util.Log.w("KhmerLive", "gemini", e) } }, ms, TimeUnit.MILLISECONDS) } catch (_: Exception) { null }
            return { f?.cancel(false) }
        }
    }
    private val http = OkHttpClient.Builder().connectTimeout(8, TimeUnit.SECONDS).readTimeout(0, TimeUnit.SECONDS).pingInterval(20, TimeUnit.SECONDS).build()
    // subtitle numbers far above the Standard pipeline's (which start at 1): the two can never collide
    private val lines = TranscriptAssembler(firstId = 100_000) { id, src, khmer, lang, done -> cb.onLine(id, src, khmer, lang, done) }

    private val queue = LinkedBlockingQueue<StreamedAudio>()
    private val lock = Any()
    private var current: StreamedAudio? = null
    private var lastAudioAt = 0L
    @Volatile private var cancel = CancelToken()
    @Volatile private var paused = false
    @Volatile private var closed = false
    private var silentFrames = 0
    private var reportedSeconds = 0.0

    val session = LiveSession({ h, r -> api.liveToken(h, r, match()) }, { url, l -> OkLiveSocket(http, url, l) }, loop, object : LiveSession.Events {
        override fun onEvent(e: LiveEvent) {
            val now = System.currentTimeMillis()
            when (e) {
                is LiveEvent.Input -> lines.input(e.text, e.lang, now)
                is LiveEvent.Output -> lines.output(e.text, now)
                is LiveEvent.Audio -> audio(e.pcm, now)
                is LiveEvent.Turn -> { lines.cut(); endStream() }
                else -> Unit
            }
        }
        override fun onState(state: String) = cb.onState(state)
        override fun onStop(why: LiveStop, resetAt: Long, detail: String) = cb.onStop(why, resetAt, detail)
    }, online = online)
    val stats: LiveSession.Stats get() = session.stats

    private val playThread = Thread({
        try {
            while (!closed) {
                val a = queue.take()
                val c = CancelToken(); cancel = c
                cb.onSpeaking(true)
                try { player.play(a, c) } catch (e: Exception) { LiveMetrics.lastVoiceError = e.message ?: "playback" }
                if (queue.isEmpty()) cb.onSpeaking(false)
            }
        } catch (_: InterruptedException) { }
    }, "kl-gemini-play")

    fun start() {
        playThread.start()
        // a stream that stopped arriving is closed, so the original sound comes back up and the next words start cleanly
        exec.scheduleWithFixedDelay({ synchronized(lock) { if (current != null && System.currentTimeMillis() - lastAudioAt > 1200) endStreamLocked() } }, 300, 300, TimeUnit.MILLISECONDS)
        session.start()
    }

    /** One 100 ms frame of the captured sound. Long silence is not sent (it would use the free allowance for nothing). */
    fun feed(frame: ByteArray, rms: Double) {
        if (closed || paused) return
        val sound = rms >= 0.0008
        LiveMetrics.liveDelay.frame(System.currentTimeMillis(), sound)
        if (sound) silentFrames = 0 else if (++silentFrames > 20) return
        session.sendAudio(frame.copyOf())
    }

    /** 3.9 subtitles only: the voice Google sends is not played (the text still arrives; no allowance is saved by this) */
    @Volatile var muted: () -> Boolean = { false }

    private fun audio(pcm: ByteArray, now: Long) {
        if (paused || closed || muted()) return
        LiveMetrics.liveDelay.audio(now)
        synchronized(lock) {
            var c = current
            if (c == null || c.bytes() > 30 * 48_000) { c?.finish(null); c = StreamedAudio(); current = c; queue.put(c) }
            c.append(pcm, pcm.size)
            lastAudioAt = now
        }
    }

    private fun endStream() = synchronized(lock) { endStreamLocked() }
    private fun endStreamLocked() { current?.finish(null); current = null }

    /** Silence the Khmer voice now and forget what is waiting (skip, catch up, pause). Subtitles stay. */
    fun flushVoice() {
        synchronized(lock) { endStreamLocked(); queue.clear() }
        cancel.cancel()
    }

    fun setPaused(p: Boolean) { paused = p; if (p) { flushVoice(); lines.cut() } else silentFrames = 0 }

    /** Seconds streamed since the last call (for the server's daily safety cap). */
    @Synchronized fun takeSeconds(): Double { val s = stats.sentSeconds; val d = s - reportedSeconds; reportedSeconds = s; return maxOf(0.0, d) }

    fun close() {
        if (closed) return
        closed = true
        session.close()
        flushVoice()
        playThread.interrupt()
        try { exec.schedule({ exec.shutdown() }, 200, TimeUnit.MILLISECONDS) } catch (_: Exception) { }
    }
}
