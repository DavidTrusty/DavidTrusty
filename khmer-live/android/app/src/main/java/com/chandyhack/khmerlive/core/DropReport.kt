package com.chandyhack.khmerlive.core

/**
 * Collects the sentences whose audio will not be spoken (catch-up, slow network, manual skip, new
 * video) and turns them into at most one notice per [windowMs], so a burst of drops reads as
 * "3 sentences skipped" instead of three flashes. Never silent (CLAUDE.md rule 4): every counted
 * reason produces a notice. Drops caused by the listener's own pause and audio-only duplicates are
 * not announced (the listener asked for the pause; a duplicate's subtitle is still shown).
 *
 * Use: report with [add] / [newVideo] / [manualSkip], then [poll]. When [poll] returns null while
 * [pending] is true, call it again at [nextAt].
 */
class DropReport(val windowMs: Long = 1500, private val clock: () -> Long = System::currentTimeMillis) {
    data class Notice(val skipped: Int, val newVideo: Boolean, val manual: Boolean)

    private var count = 0
    private var newVideo = false
    private var manual = false
    private var lastShown = Long.MIN_VALUE / 2

    /** One sentence's audio was dropped for [reason] (Pipeline.Events.onAudioSkipped). Returns true when it is counted. */
    @Synchronized fun add(reason: String): Boolean {
        if (reason !in COUNTED) return false
        count++
        return true
    }

    /** The listener moved to another clip: the notice says so ("previous translation cleared"). */
    @Synchronized fun newVideo() { newVideo = true }

    /** The listener pressed skip / catch up: there is a notice even when nothing was waiting. */
    @Synchronized fun manualSkip() { manual = true }

    @Synchronized fun pending(): Boolean = count > 0 || newVideo || manual

    /** When the next notice may be shown. */
    @Synchronized fun nextAt(): Long = lastShown + windowMs

    /** The notice to show now, or null (nothing pending, or one was shown less than [windowMs] ago). */
    @Synchronized fun poll(): Notice? {
        if (!pending()) return null
        val now = clock()
        if (now - lastShown < windowMs) return null
        val n = Notice(count, newVideo, manual)
        count = 0; newVideo = false; manual = false; lastShown = now
        return n
    }

    @Synchronized fun reset() { count = 0; newVideo = false; manual = false; lastShown = Long.MIN_VALUE / 2 }

    companion object {
        /** reasons that are announced; "pause" and "duplicate" are not */
        val COUNTED = setOf("catch_up", "transition", "skip", "slow_network")
    }
}
