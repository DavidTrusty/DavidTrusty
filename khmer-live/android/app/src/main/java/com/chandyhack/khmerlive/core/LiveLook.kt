package com.chandyhack.khmerlive.core

import kotlin.math.log10

/**
 * 4.1 Prism Liquid Glass: what the native Live media screen and the floating controller SHOW for the real state of a
 * session. Android-free (JVM tests). Nothing here changes the session: it only reads the status the service publishes
 * (AppState.Status, by name) and the level the app's own voice player reports (AppState.voiceLevel).
 *
 * A state is never invented: "speaking" only while the app's player reports sound (or the phone's own voice is playing,
 * level -1); "reconnecting" / "waiting" / "no internet" only when the service says so; nothing active after the end.
 */
object LiveLook {
    enum class Look { STOPPED, STARTING, LISTENING, TRANSLATING, SPEAKING, PAUSED, CALL, RECONNECTING, OFFLINE, WAITING }

    /** the connection line under the state chip */
    enum class Conn { NONE, CONNECTING, ONLINE, RECONNECTING, OFFLINE, WAITING, UNREACHABLE, SERVICE }

    /** [status] = AppState Status name; [speaking] = SpeakingHold's answer for the current voice level */
    fun of(status: String, speaking: Boolean): Look = when (status) {
        "IDLE" -> Look.STOPPED
        "STARTING" -> Look.STARTING
        "LISTENING", "TRANSLATING" -> if (speaking) Look.SPEAKING else if (status == "LISTENING") Look.LISTENING else Look.TRANSLATING
        "PAUSED" -> Look.PAUSED
        "CALL" -> Look.CALL
        "RECONNECTING", "UNREACHABLE", "SERVICE" -> Look.RECONNECTING
        "OFFLINE" -> Look.OFFLINE
        "WAITING" -> Look.WAITING
        else -> Look.STOPPED
    }

    fun connection(status: String): Conn = when (status) {
        "IDLE" -> Conn.NONE
        "STARTING" -> Conn.CONNECTING
        "RECONNECTING" -> Conn.RECONNECTING
        "OFFLINE" -> Conn.OFFLINE
        "WAITING" -> Conn.WAITING
        "UNREACHABLE" -> Conn.UNREACHABLE
        "SERVICE" -> Conn.SERVICE
        else -> Conn.ONLINE
    }

    /** a voice level that means "the app's voice is sounding": the player's RMS above silence, or -1 (phone's own voice) */
    fun sounding(level: Float): Boolean = level < 0f || level > SILENT_LEVEL

    const val SILENT_LEVEL = 0.0005f

    /**
     * "Speaking" stays on for [holdMs] after the last sounding level, so the short gaps between words do not make the
     * chip flicker between speaking and translating. It goes off at once when the voice level was never sounding.
     */
    class SpeakingHold(private val holdMs: Long = 700) {
        private var lastSound = Long.MIN_VALUE
        fun update(level: Float, now: Long): Boolean {
            if (sounding(level)) lastSound = now
            return lastSound != Long.MIN_VALUE && now - lastSound <= holdMs
        }
        fun reset() { lastSound = Long.MIN_VALUE }
    }
}

/** Session time, from the real start of the session (LiveMetrics.startedAt). */
object SessionClock {
    /** "0:05", "12:34", "1:02:03"; negative or unknown → "0:00" */
    fun format(elapsedMs: Long): String {
        val s = (elapsedMs.coerceAtLeast(0L)) / 1000
        val h = s / 3600; val m = (s % 3600) / 60; val sec = s % 60
        return if (h > 0) "%d:%02d:%02d".format(h, m, sec) else "%d:%02d".format(m, sec)
    }

    /** null when nothing should be shown (no session running or no start time) */
    fun elapsed(running: Boolean, startedAt: Long, now: Long): Long? = if (!running || startedAt <= 0L) null else (now - startedAt).coerceAtLeast(0L)
}

/**
 * The bars of the small waveform of the Khmer voice (WaveformView). Only real levels are drawn:
 *  - a level > 0 from the app's own player → bars (dB scale);
 *  - silence → the bars decay to a calm flat line within [size] samples, then nothing changes any more;
 *  - level -1 (the phone's own voice: its level cannot be measured) → [unknown] = true, the view draws a clearly
 *    different, still "level not measurable" mark — never a made-up moving pattern.
 * [push] returns whether anything visible changed, so the view redraws only for new level data or during the decay.
 */
class WaveModel(val size: Int = 18) {
    val bars = FloatArray(size)
    var head = 0
        private set
    var unknown = false
        private set

    /** all bars at zero and not unknown: the flat line */
    val flat: Boolean get() = !unknown && bars.all { it == 0f }

    fun push(level: Float): Boolean {
        if (level < 0f) {
            if (unknown) return false
            unknown = true; bars.fill(0f); head = 0
            return true
        }
        val wasUnknown = unknown
        unknown = false
        val v = barOf(level)
        if (v == 0f && !wasUnknown && bars.all { it == 0f }) return false // silent and already flat: nothing to redraw
        bars[head] = v
        head = (head + 1) % size
        return true
    }

    fun reset(): Boolean {
        val changed = unknown || bars.any { it != 0f }
        unknown = false; bars.fill(0f); head = 0
        return changed
    }

    /** bar i, oldest first */
    fun bar(i: Int): Float = bars[(head + i) % size]

    companion object {
        /** dB scale: -54 dB → 0, 0 dB → 1 */
        fun barOf(level: Float): Float =
            if (level <= LiveLook.SILENT_LEVEL) 0f else ((20 * log10(level.toDouble()) + 54) / 54).toFloat().coerceIn(0.05f, 1f)
    }
}

/** Android's "Remove animations" / animator duration scale 0 → no animation at all. */
object Motion {
    fun enabledFor(animatorScale: Float): Boolean = animatorScale > 0f

    /** fade-in used when a subtitle line changes: the text is set first, then only its alpha moves, ≤ 150 ms */
    const val FADE_MS = 120L
    const val FADE_FROM = 0.35f
}
