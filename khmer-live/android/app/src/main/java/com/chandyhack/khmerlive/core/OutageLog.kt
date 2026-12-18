package com.chandyhack.khmerlive.core

import org.json.JSONArray
import org.json.JSONObject

/**
 * 4.1.1: the recent interruptions of Live Media, kept on the phone across restarts of the app (Diagnostics →
 * Connection and continuity, and the copyable report). Each entry: when, what kind ("start", "down", "up", "end",
 * "consent", "engine", "voice"), a short technical detail (a cause word, an HTTP status, an end reason), and how
 * long an interruption lasted. Never a key, a token, an access code, an address with a token, or any word that
 * was heard or translated: [add] keeps only short plain details and drops anything that looks like a secret.
 */
class OutageLog(
    saved: String = "",
    private val save: (String) -> Unit = {},
    private val clock: () -> Long = System::currentTimeMillis,
    private val max: Int = MAX,
) {
    class Entry(val at: Long, val kind: String, val detail: String, val status: Int = 0, val durMs: Long = 0)

    private val entries = ArrayList<Entry>()

    init {
        try {
            val a = JSONArray(saved.ifEmpty { "[]" })
            for (i in 0 until a.length()) {
                val o = a.optJSONObject(i) ?: continue
                entries.add(Entry(o.optLong("at"), clean(o.optString("kind")), clean(o.optString("detail")), o.optInt("status"), o.optLong("durMs")))
            }
            while (entries.size > max) entries.removeAt(0)
        } catch (_: Exception) { entries.clear() }
    }

    @Synchronized fun add(kind: String, detail: String = "", status: Int = 0, durMs: Long = 0) {
        entries.add(Entry(clock(), clean(kind), clean(detail), status, durMs))
        while (entries.size > max) entries.removeAt(0)
        try { save(json()) } catch (_: Exception) { }
    }

    @Synchronized fun all(): List<Entry> = entries.toList()

    @Synchronized fun json(): String = JSONArray().also { a ->
        entries.forEach { e ->
            a.put(JSONObject().put("at", e.at).put("kind", e.kind).put("detail", e.detail).apply {
                if (e.status > 0) put("status", e.status)
                if (e.durMs > 0) put("durMs", e.durMs)
            })
        }
    }.toString()

    companion object {
        const val MAX = 40

        /**
         * Short, plain, and nothing that could be a secret: at most 80 characters of letters, digits and simple
         * punctuation; a long unbroken run (a token, a key) or a URL query is replaced.
         */
        fun clean(s: String): String {
            var t = s.replace(Regex("https?://\\S+"), "<address>")
            t = t.replace(Regex("[A-Za-z0-9_\\-.=+/]{24,}"), "<removed>")
            t = t.replace(Regex("[^\\p{L}\\p{N} .,:;()/_\\-<>%]"), "")
            return t.take(80)
        }
    }
}
