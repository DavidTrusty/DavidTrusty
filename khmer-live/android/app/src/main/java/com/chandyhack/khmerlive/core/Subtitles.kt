package com.chandyhack.khmerlive.core

/**
 * 3.9 floating subtitles: what the subtitle window shows and for how long. Android-free, so it has JVM tests.
 *
 * Output modes ([Output]): voice only, subtitles only, voice and subtitles (default, the 3.8 behaviour).
 * "Original and translated together" is the dual option on top of a mode that shows subtitles.
 *
 * Timing: a translated line that the voice will speak is shown when its voice starts (subtitle and voice together);
 * if the voice has not started after [WAIT_FOR_VOICE_MS] (slow voice, dropped by catch-up, no voice) it is shown anyway
 * — a subtitle is never lost (rule 4). Without voice (subtitles only) it is shown as soon as it is translated.
 * A shown line stays for a reading time from its length ([holdMs]); a newer line replaces it at once.
 */
object Output {
    const val VOICE = "voice"
    const val SUBTITLES = "subtitles"
    const val BOTH = "both"
    val ALL = setOf(VOICE, SUBTITLES, BOTH)
    fun speaks(mode: String) = mode != SUBTITLES
    fun shows(mode: String) = mode != VOICE
}

class SubtitleTimeline(private val clock: () -> Long = System::currentTimeMillis) {
    data class Cue(val id: Int, val khmer: String, val source: String, val shownAt: Long, val until: Long)

    private class Waiting(val id: Int, val khmer: String, val source: String, val since: Long)

    private val lock = Any()
    private var shown: Cue? = null
    private val waiting = ArrayList<Waiting>()

    /** A line was translated. [voiceWillSpeak] = it went to the voice queue (shown when the voice starts). */
    fun translated(id: Int, khmer: String, source: String, voiceWillSpeak: Boolean) = synchronized(lock) {
        if (khmer.isBlank()) return@synchronized
        if (voiceWillSpeak) { waiting.removeAll { it.id == id }; waiting.add(Waiting(id, khmer, source, clock())) }
        else show(id, khmer, source)
    }

    /** The voice of line [id] starts now. */
    fun voiceStarted(id: Int) = synchronized(lock) {
        val i = waiting.indexOfFirst { it.id == id }
        if (i < 0) return@synchronized
        // anything older that never got its voice is shown no later than now (in order)
        val w = waiting[i]
        repeat(i + 1) { waiting.removeAt(0) }
        show(w.id, w.khmer, w.source)
    }

    /** The voice of [id] will not be played (skip, catch-up, duplicate, no voice): show its subtitle now. */
    fun voiceDropped(id: Int) = synchronized(lock) {
        val i = waiting.indexOfFirst { it.id == id }
        if (i < 0) return@synchronized
        val w = waiting.removeAt(i)
        show(w.id, w.khmer, w.source)
    }

    /** What to show now (null = nothing; the window hides). Lines that waited too long for their voice are shown. */
    fun current(): Cue? = synchronized(lock) {
        val now = clock()
        val late = waiting.filter { now - it.since >= WAIT_FOR_VOICE_MS }
        if (late.isNotEmpty()) { waiting.removeAll(late); late.last().let { show(it.id, it.khmer, it.source) } }
        shown?.takeIf { now < it.until }
    }

    /** Session ended or a new clip: nothing old stays on the screen. */
    fun clear() = synchronized(lock) { shown = null; waiting.clear() }

    private fun show(id: Int, khmer: String, source: String) {
        val now = clock()
        shown = Cue(id, khmer, source, now, now + holdMs(khmer))
    }

    companion object {
        const val WAIT_FOR_VOICE_MS = 4_000L
        const val MIN_HOLD_MS = 2_500L
        const val MAX_HOLD_MS = 9_000L
        /** Khmer is read at roughly 11–14 characters per second (orthographic characters incl. vowel signs) */
        const val MS_PER_CHAR = 90L

        fun holdMs(text: String): Long = (text.length * MS_PER_CHAR + 800).coerceIn(MIN_HOLD_MS, MAX_HOLD_MS)
    }
}

/** Text shaping for the subtitle window. Line breaking itself is Android's (Khmer dictionary breaking, km locale). */
object SubtitleText {
    /** places where Khmer and other text may be cut: spaces, zero-width space, Khmer and Latin punctuation */
    private val BOUNDARY = charArrayOf(' ', '​', '។', '៕', '៖', ',', '.', '!', '?', '。', '，')

    /**
     * The end of [text] in at most [maxChars] characters, cut at a boundary when one is near, with "… " in front.
     * A compact subtitle shows the newest words, which the voice is saying, not the beginning of a long sentence.
     */
    fun tail(text: String, maxChars: Int): String {
        val t = text.trim()
        if (t.length <= maxChars || maxChars < 8) return t
        val start = t.length - maxChars
        var cut = start
        for (i in start until minOf(t.length, start + maxChars / 3)) if (t[i] in BOUNDARY) { cut = i + 1; break }
        // never split a Khmer cluster: move forward past combining signs (vowels, coeng, diacritics)
        while (cut < t.length && isKhmerCombining(t[cut])) cut++
        return "… " + t.substring(cut).trimStart()
    }

    /** Khmer dependent vowels, signs and the coeng (U+17B6–U+17D3, U+17DD) cannot start a line */
    fun isKhmerCombining(c: Char) = c in 'ា'..'៓' || c == '៝' || c == '‌' || c == '‍'

    /** characters per subtitle in compact / expanded layout for a size, measured roughly for a phone in portrait */
    fun maxChars(size: String, expanded: Boolean): Int {
        val perLine = when (size) { "s" -> 44; "l" -> 30; "xl" -> 24; else -> 36 }
        return perLine * (if (expanded) 4 else 2)
    }

    /** text size in sp */
    fun sizeSp(size: String): Float = when (size) { "s" -> 15f; "l" -> 24f; "xl" -> 30f; else -> 19f }
}

/**
 * 4.1 Prism look of the floating subtitle window, from the existing settings (subBg dark / light / none, subOpacity
 * 0–100, subLayout compact / expanded). Colours are ARGB ints. Android-free (JVM tests).
 */
object SubtitleLook {
    data class Look(val background: Int, val border: Int, val text: Int, val original: Int,
                    val radiusDp: Float, val padHDp: Int, val padTopDp: Int, val padBottomDp: Int)

    /** opacity percent → alpha 0…255, clamped */
    fun alpha(opacity: Int): Int = (opacity.coerceIn(0, 100) * 255 + 50) / 100

    fun of(bg: String, opacity: Int, expanded: Boolean): Look {
        val a = alpha(opacity)
        val (back, border, text, original) = when (bg) {
            "light" -> listOf(argb(a, 0xF0, 0xF5, 0xFF), argb(0x24, 0x42, 0x7B, 0xFF), argb(255, 0x10, 0x18, 0x27), argb(255, 0x2B, 0x35, 0x50))
            "none" -> listOf(0, 0, argb(255, 0xFF, 0xFF, 0xFF), argb(255, 0xE6, 0xEE, 0xFF))
            else -> listOf(argb(a, 0x10, 0x18, 0x27), argb(0x1F, 0xFF, 0xFF, 0xFF), argb(255, 0xF0, 0xF5, 0xFF), argb(255, 0xD5, 0xDC, 0xEA))
        }
        return if (expanded) Look(back, border, text, original, 26f, 20, 12, 14)
        else Look(back, border, text, original, 26f, 16, 6, 8)
    }

    private fun argb(a: Int, r: Int, g: Int, b: Int): Int = (a shl 24) or (r shl 16) or (g shl 8) or b
}
