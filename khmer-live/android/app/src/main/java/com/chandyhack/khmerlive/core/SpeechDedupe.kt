package com.chandyhack.khmerlive.core

/**
 * Keeps the voice from saying the same sentence twice in a row when the recogniser repeats itself
 * (Whisper is known to return the same phrase for two overlapping recordings, or to repeat
 * "Thank you." over quiet passages). A sentence is a repeat when its normalised text — lower case,
 * punctuation removed, white space collapsed — equals one of the last [keep] sentences spoken within
 * [windowMs]. Only the AUDIO of a repeat is dropped: its subtitle is still shown. A replay the
 * listener asked for never goes through here.
 */
class SpeechDedupe(
    private val keep: Int = 4,
    private val windowMs: Long = 8_000,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private class Entry(val key: String, val at: Long)
    private val recent = ArrayDeque<Entry>()

    /**
     * True when [texts] (the source words and/or the Khmer sentence) repeat a recent sentence; then
     * nothing is remembered. Otherwise the normalised texts are remembered and false is returned.
     */
    @Synchronized
    fun isRepeat(vararg texts: String): Boolean {
        val now = clock()
        while (recent.isNotEmpty() && (now - recent.first().at > windowMs)) recent.removeFirst()
        val keys = texts.map { normalise(it) }.filter { it.isNotEmpty() }
        if (keys.isEmpty()) return false
        if (keys.any { k -> recent.any { it.key == k } }) return true
        for (k in keys) recent.addLast(Entry(k, now))
        while (recent.size > keep * texts.size.coerceAtLeast(1)) recent.removeFirst()
        return false
    }

    @Synchronized fun clear() = recent.clear()

    companion object {
        /** Lower case; punctuation and symbols become spaces (Khmer signs such as ។ and ៖ included); runs of space collapse. */
        fun normalise(s: String): String {
            val sb = StringBuilder(s.length)
            var space = false
            for (ch in s.lowercase()) {
                val sep = Character.isWhitespace(ch) || ch == '​' || isPunct(ch)
                if (sep) { space = true; continue }
                if (space && sb.isNotEmpty()) sb.append(' ')
                space = false
                sb.append(ch)
            }
            return sb.toString()
        }

        private fun isPunct(ch: Char): Boolean = when (Character.getType(ch).toByte()) {
            Character.CONNECTOR_PUNCTUATION, Character.DASH_PUNCTUATION, Character.START_PUNCTUATION, Character.END_PUNCTUATION,
            Character.INITIAL_QUOTE_PUNCTUATION, Character.FINAL_QUOTE_PUNCTUATION, Character.OTHER_PUNCTUATION,
            Character.MATH_SYMBOL, Character.CURRENCY_SYMBOL, Character.MODIFIER_SYMBOL, Character.OTHER_SYMBOL -> true
            else -> false
        }
    }
}
