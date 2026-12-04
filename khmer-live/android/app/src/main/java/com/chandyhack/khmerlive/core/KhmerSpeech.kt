package com.chandyhack.khmerlive.core

/**
 * Prepares a translated Khmer sentence for the voice (3.4). The words are never changed: only what a
 * voice engine reads badly or flatly is tidied.
 *  - symbols a voice would read aloud or stumble on (markdown marks, brackets, emoji) are removed;
 *  - runs of spaces become one (in Khmer a space is a phrase break: one natural pause, not several);
 *  - a sentence without final punctuation gets "។", so the voice ends with a falling tone instead of
 *    sounding cut off; questions and exclamations keep their own mark.
 */
object KhmerSpeech {
    private val MARKS = Regex("[*_#`~|<>\\[\\]{}\\\\^]+")
    private val SPACES = Regex("[\\s\\u200b]+")
    private val ENDS = setOf('។', '៕', '?', '!', '៖', '.', '…', '៘')

    fun polish(text: String): String {
        val sb = StringBuilder()
        var i = 0
        while (i < text.length) {
            val cp = text.codePointAt(i)
            // emoji, pictographs, variation selectors and joiners used by them
            val skip = cp in 0x1F000..0x1FAFF || cp in 0x2600..0x27BF || cp in 0xFE00..0xFE0F || cp == 0x200D || cp in 0xE0020..0xE007F
            if (!skip) sb.appendCodePoint(cp)
            i += Character.charCount(cp)
        }
        var s = MARKS.replace(sb, " ")
        s = s.replace('“', ' ').replace('”', ' ').replace('"', ' ').replace('«', ' ').replace('»', ' ')
        s = SPACES.replace(s, " ").trim()
        // a Latin full stop after Khmer text is the Khmer full stop
        if (s.endsWith(".") && s.length > 1 && s[s.length - 2] in 'ក'..'៿') s = s.dropLast(1) + "។"
        s = s.replace(" ។", "។").replace(" ៕", "៕")
        if (s.isNotEmpty() && s.last() !in ENDS && s.any { it in 'ក'..'៿' }) s += "។"
        return s
    }
}
