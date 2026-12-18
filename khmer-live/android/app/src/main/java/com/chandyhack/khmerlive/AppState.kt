package com.chandyhack.khmerlive

import android.os.Handler
import android.os.Looper
import java.util.concurrent.CopyOnWriteArraySet

/** 3.6.1: OFFLINE = no network, it continues by itself; WAITING = a free service's per-minute limit, it continues by itself;
 *  RECONNECTING = Gemini Live opening a new connection. None of them is ever shown while the session is not running.
 *  4.1.1: OFFLINE only after the phone's internet was verified missing; UNREACHABLE = the Khmer Live server cannot be
 *  reached although the network is there; SERVICE = the server or the free translation service had a problem. */
enum class Status { IDLE, STARTING, LISTENING, TRANSLATING, PAUSED, CALL, RECONNECTING, OFFLINE, WAITING, UNREACHABLE, SERVICE }

/** One subtitle line. [khmer] is null while the translation is on its way or when it failed. */
data class Line(val id: Int, val source: String, val khmer: String?, val failed: Boolean = false)

/**
 * What the screen, the notification and the floating controller show. Lives in memory only: the
 * last few subtitle lines are gone when the session ends — there is no history.
 */
object AppState {
    data class Snapshot(
        val status: Status = Status.IDLE,
        val lang: String = "",
        val lines: List<Line> = emptyList(),
        /** why the session stopped, or another message that needs attention (already localised) */
        val message: String = "",
        /** capture hint (already localised), shown while it applies */
        val hint: String = "",
        /** passing notice such as "new video" */
        val notice: String = "",
        val voiceEngine: String? = null,
        val voiceKnown: Boolean = false,
        val remainingRequests: Int? = null,
        val remainingSource: String? = null,
        val paceSeconds: Double = 6.0,
        /** "media" | "mic" of the running session */
        val source: String = "media",
        /** the floating controller was hidden by the user (translation continues) */
        val overlayHidden: Boolean = false,
        /** how far the Khmer voice is behind, whole seconds in ms (LagStatus.published); 0 = on time */
        val lagMs: Long = 0,
        /** why the session paused by itself (headphones disconnected, another app took the sound), already localised */
        val pauseReason: String = "",
        /** 3.6.1: why the last session ended (user | screen_locked | projection_ended | quota | silence | offline | unauthorized | error); "" while running */
        val endReason: String = "",
        /** 3.6.1: while WAITING, when the free service said it can be asked again (ms since 1970), 0 = unknown */
        val waitUntil: Long = 0,
    ) {
        val running: Boolean get() = status != Status.IDLE
        /** the last translated sentence, for the bridge, the overlay and "replay" */
        val lastKhmer: String get() = lines.lastOrNull { it.khmer != null }?.khmer ?: ""
        val lastSource: String get() = lines.lastOrNull { it.khmer != null }?.source ?: ""
    }

    /**
     * 3.9 session transcript: the original and Khmer lines of the current (or last) Live media session, at most
     * [HISTORY_MAX], in memory only — never written to storage, never sent anywhere. Kept after Stop so the listener can
     * still read, copy or save lines (saving goes through the web app's own opt-in history); cleared when the next
     * session starts, with [clearHistory], or when Android ends the app. No audio is ever kept (rule 5).
     */
    val history = com.chandyhack.khmerlive.core.SessionHistory(HISTORY_MAX)
    const val HISTORY_MAX = 300

    /** "Remember this moment" marks, memory only, taken by the web app (bridge mediaBookmarks()). */
    val bookmarks = com.chandyhack.khmerlive.core.Bookmarks()

    /** Level (0…1) of the Khmer voice being played by this app, for the floating waveform. -1 = unknown (the phone's TTS plays it). */
    @Volatile var voiceLevel: Float = 0f

    @Volatile var snapshot = Snapshot()
        private set

    private val main = Handler(Looper.getMainLooper())
    private val observers = CopyOnWriteArraySet<(Snapshot) -> Unit>()
    private const val MAX_LINES = 4

    fun observe(o: (Snapshot) -> Unit) { observers.add(o); main.post { o(snapshot) } }
    fun unobserve(o: (Snapshot) -> Unit) { observers.remove(o) }

    @Synchronized
    fun update(f: (Snapshot) -> Snapshot) {
        val next = f(snapshot)
        if (next == snapshot) return
        snapshot = next
        main.post { val s = snapshot; observers.forEach { it(s) } }
    }

    fun heard(id: Int, source: String, lang: String) = history.heard(id, source, lang, System.currentTimeMillis()).let { update { s ->
        s.copy(lang = lang, lines = (s.lines.filter { it.id != id } + Line(id, source, null)).takeLast(MAX_LINES))
    } }

    fun translated(id: Int, khmer: String) { history.translated(id, khmer); update { s -> s.copy(lines = s.lines.map { if (it.id == id) it.copy(khmer = khmer) else it }) } }
    fun failed(id: Int) { history.failed(id); update { s -> s.copy(lines = s.lines.map { if (it.id == id) it.copy(failed = true) else it }) } }
    fun clearHistory() = history.clear()

    /** A session ended: nothing of what was heard stays in memory. */
    fun sessionEnded(message: String = "", reason: String = "") { voiceLevel = 0f; update { Snapshot(message = message, source = it.source, endReason = reason) } }
}
