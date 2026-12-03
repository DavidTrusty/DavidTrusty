package com.chandyhack.khmerlive.core

/** Language codes as the backend reports them (Whisper sends names such as "french"). */
object Langs {
    private val BY_NAME = mapOf(
        "khmer" to "km", "french" to "fr", "english" to "en", "chinese" to "zh", "mandarin" to "zh", "cantonese" to "zh",
        "vietnamese" to "vi", "thai" to "th", "japanese" to "ja", "korean" to "ko", "russian" to "ru", "german" to "de",
        "spanish" to "es", "indonesian" to "id", "malay" to "ms", "hindi" to "hi", "arabic" to "ar", "portuguese" to "pt",
        "italian" to "it", "lao" to "lo", "burmese" to "my", "tagalog" to "tl", "turkish" to "tr", "dutch" to "nl",
    )
    private val KM = mapOf(
        "km" to "ខ្មែរ", "fr" to "បារាំង", "en" to "អង់គ្លេស", "zh" to "ចិន", "vi" to "វៀតណាម", "th" to "ថៃ", "ja" to "ជប៉ុន",
        "ko" to "កូរ៉េ", "ru" to "រុស្ស៊ី", "de" to "អាល្លឺម៉ង់", "es" to "អេស្ប៉ាញ", "id" to "ឥណ្ឌូនេស៊ី", "ms" to "ម៉ាឡេ",
        "hi" to "ហិណ្ឌូ", "ar" to "អារ៉ាប់", "pt" to "ព័រទុយហ្គាល់", "it" to "អ៊ីតាលី", "lo" to "ឡាវ", "my" to "ភូមា",
    )
    private val EN = BY_NAME.entries.associate { it.value to it.key.replaceFirstChar(Char::uppercase) } + mapOf("zh" to "Chinese")

    /** 'fr-FR', 'FR', 'french', 'zh-Hans' … → short code; unknown codes pass through lower-cased; nothing → "und". */
    fun norm(code: String?): String {
        if (code.isNullOrBlank()) return "und"
        val c = code.trim().lowercase()
        BY_NAME[c]?.let { return it }
        val short = c.split('-', '_')[0]
        return when (short) { "cmn", "yue" -> "zh"; "khm" -> "km"; else -> short }
    }

    /** Only codes of 2–3 letters may be sent as a hint (the backend rejects anything else). */
    fun isWireCode(code: String): Boolean = Regex("^[a-z]{2,3}$").matches(code) && code != "und"

    fun name(code: String, khmer: Boolean): String = (if (khmer) KM[code] else EN[code]) ?: code.uppercase()
}
