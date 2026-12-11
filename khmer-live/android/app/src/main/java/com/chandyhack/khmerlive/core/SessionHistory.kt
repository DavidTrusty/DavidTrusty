package com.chandyhack.khmerlive.core

/**
 * 3.9: the lines of one Live media session (original words, Khmer, language, time), newest last, at most [max].
 * Memory only. Android-free so it has JVM tests. Gemini Live updates a line while it grows (same id).
 */
class SessionHistory(private val max: Int) {
    data class Entry(val id: Int, val source: String, val khmer: String?, val lang: String, val at: Long, val failed: Boolean = false)

    private val lines = ArrayList<Entry>()

    @Synchronized fun heard(id: Int, source: String, lang: String, at: Long) {
        val i = lines.indexOfFirst { it.id == id }
        if (i >= 0) { lines[i] = lines[i].copy(source = source, lang = lang); return }
        lines.add(Entry(id, source, null, lang, at))
        while (lines.size > max) lines.removeAt(0)
    }

    @Synchronized fun translated(id: Int, khmer: String) {
        val i = lines.indexOfFirst { it.id == id }
        if (i >= 0) lines[i] = lines[i].copy(khmer = khmer, failed = false)
    }

    @Synchronized fun failed(id: Int) {
        val i = lines.indexOfFirst { it.id == id }
        if (i >= 0) lines[i] = lines[i].copy(failed = true)
    }

    @Synchronized fun all(): List<Entry> = lines.toList()
    @Synchronized fun find(id: Int): Entry? = lines.firstOrNull { it.id == id }
    @Synchronized fun clear() = lines.clear()

    /** case-insensitive search in the original and the Khmer text */
    @Synchronized fun search(q: String): List<Entry> {
        val n = q.trim().lowercase()
        if (n.isEmpty()) return lines.toList()
        return lines.filter { it.source.lowercase().contains(n) || (it.khmer?.lowercase()?.contains(n) == true) }
    }
}
