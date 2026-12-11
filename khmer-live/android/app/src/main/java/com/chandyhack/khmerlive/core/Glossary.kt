package com.chandyhack.khmerlive.core

/**
 * 3.7 personal dictionary on Android (a port of app/src/core/glossary.ts; keep both identical). The page hands
 * over "source = translation" lines (setMediaOptions({glossary})); each translate request sends only the
 * entries whose source OR translation occurs in the sentence or its context, within [SEND_CHARS].
 * Android-free, JVM-tested.
 */
object Glossary {
    const val SEND_CHARS = 2000
    const val KEEP_CHARS = 40000

    data class Entry(val src: String, val tgt: String, val line: String)

    fun parse(g: String): List<Entry> = g.split(Regex("\\r?\\n")).mapNotNull { raw ->
        val line = raw.trim()
        val i = line.indexOf('=')
        if (i <= 0) return@mapNotNull null
        val s = line.substring(0, i).trim(); val t = line.substring(i + 1).trim()
        if (s.isEmpty() || t.isEmpty()) null else Entry(s, t, "$s = $t")
    }

    private val latinWord = Regex("^[\\p{IsLatin}\\p{IsCyrillic}\\p{IsGreek}\\p{N}\\s'’.-]+$")
    private fun isWordChar(c: Char?): Boolean = c != null && (Character.isLetter(c) || Character.isDigit(c))

    /** Alphabetic scripts match whole words; Khmer, Chinese, Thai … match as written. Both sides lower-cased. */
    fun occurs(term: String, hay: String): Boolean {
        val t = term.lowercase()
        if (t.isEmpty()) return false
        if (!latinWord.matches(t)) return hay.contains(t)
        var from = 0
        while (true) {
            val i = hay.indexOf(t, from)
            if (i < 0) return false
            val before = if (i == 0) null else hay[i - 1]
            val after = hay.getOrNull(i + t.length)
            if (!isWordChar(before) && !isWordChar(after)) return true
            from = i + 1
        }
    }

    fun relevant(glossary: String, text: String, maxChars: Int = SEND_CHARS): String {
        val hay = text.lowercase()
        if (hay.isBlank() || glossary.isBlank()) return ""
        val seen = HashSet<String>()
        val out = StringBuilder()
        var used = 0
        for (e in parse(glossary)) {
            val key = e.src.lowercase()
            if (key in seen) continue
            if (!occurs(e.src, hay) && !occurs(e.tgt, hay)) continue
            if (used + e.line.length + 1 > maxChars) break
            seen += key
            if (out.isNotEmpty()) out.append('\n')
            out.append(e.line); used += e.line.length + 1
        }
        return out.toString()
    }
}
