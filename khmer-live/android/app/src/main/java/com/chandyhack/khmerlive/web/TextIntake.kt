package com.chandyhack.khmerlive.web

/**
 * 3.8 Translate Anywhere: text that arrives by an explicit user action — "Translate with Khmer Live" in the
 * text-selection menu of another app (ACTION_PROCESS_TEXT) or the app shortcut "Translate copied text"
 * (the clipboard is read once, only after that tap, never in the background). Pure, JVM-tested.
 * The text then follows the existing share path (ShareStore item "text" → Text translation screen).
 */
object TextIntake {
    const val ACTION_TRANSLATE_CLIPBOARD = "com.chandyhack.khmerlive.TRANSLATE_CLIPBOARD"
    /** The text screen accepts 5 000 characters. */
    const val MAX = 5000

    /** Trimmed text within [MAX], or null when there is nothing to translate. */
    fun clean(text: CharSequence?): String? {
        val t = text?.toString()?.trim() ?: return null
        if (t.isEmpty() || t.none { Character.isLetterOrDigit(it) }) return null
        return t.take(MAX)
    }
}
