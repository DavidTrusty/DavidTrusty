package com.chandyhack.khmerlive.core

/**
 * 3.6.1: the record of a long Live Media session's interruptions, for Diagnostics and the copyable report.
 * Each interruption has a reason ("network", "free service limit", "Gemini reconnecting", …), the time it
 * started, and — when the translation came back by itself — how long it lasted. How the session ended is
 * kept as well (who or what stopped it, after how long), so the next physical test shows the real cause.
 * Names, times and counts only: never a key, a token or a word that was heard or translated.
 */
class Continuity(private val now: () -> Long = { System.currentTimeMillis() }) {
    @Volatile var interruptions = 0; private set
    @Volatile var recoveries = 0; private set
    @Volatile var longestDownMs = 0L; private set
    @Volatile var reason = ""; private set
    private var downSince = 0L
    private var interrupted = false
    private val entries = ArrayList<String>()

    val isDown: Boolean @Synchronized get() = interrupted

    @Synchronized fun reset() { interruptions = 0; recoveries = 0; longestDownMs = 0; reason = ""; downSince = 0; interrupted = false; entries.clear() }

    /** the translation is interrupted for [why]; true when this starts a new interruption (a change of reason is logged too) */
    @Synchronized fun down(why: String): Boolean {
        if (interrupted) { if (why != reason) { reason = why; add("still interrupted: $why") }; return false }
        interrupted = true; downSince = now(); reason = why; interruptions++
        add("interrupted: $why")
        return true
    }

    /** the translation works again; returns how long it was interrupted, or null if it was not */
    @Synchronized fun up(): Long? {
        if (!interrupted) return null
        val ms = now() - downSince
        interrupted = false; downSince = 0; recoveries++; longestDownMs = maxOf(longestDownMs, ms)
        add("recovered after ${fmt(ms)} ($reason)")
        reason = ""
        return ms
    }

    @Synchronized fun note(what: String) = add(what)
    @Synchronized fun log(): String = entries.joinToString(" | ")

    private fun add(what: String) {
        val t = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(java.util.Date(now()))
        entries.add("$t $what"); while (entries.size > MAX) entries.removeAt(0)
    }

    companion object {
        const val MAX = 12
        fun fmt(ms: Long): String = if (ms < 60_000) "%.1f s".format(java.util.Locale.US, ms / 1000.0) else "${ms / 60_000} min ${(ms % 60_000) / 1000} s"

        /** how the last session ended, stored as one line in the settings: "reason|endedAtMs|seconds" */
        fun endLine(reason: String, endedAt: Long, seconds: Long): String = "${reason.replace("|", "/")}|$endedAt|$seconds"
        fun parseEnd(line: String): Triple<String, Long, Long>? {
            val p = line.split('|'); if (p.size != 3) return null
            return Triple(p[0], p[1].toLongOrNull() ?: return null, p[2].toLongOrNull() ?: return null)
        }
    }
}
