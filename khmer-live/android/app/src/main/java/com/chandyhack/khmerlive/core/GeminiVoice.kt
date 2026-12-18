package com.chandyhack.khmerlive.core

/**
 * 4.2: the Gemini voice for the Standard engine (api/voice.php; the key stays on the server). Used only when the
 * session's `tts` contains "gemini" and the session is Live media (never confidential: the server refuses it too).
 *
 * The sentence's male / female choice (Smart Dubbing or the fixed voice) is passed on: the preset the user picked for
 * that gender in Compare voices (`geminiMale` / `geminiFemale`, only if the server lists it), otherwise "male" /
 * "female" and the server uses the owner's presets. We never decide which preset "is" male or female.
 * The audio is played by the app's own player (VoiceLeveler: normalisation, boost, limiter), like Azure.
 * A refusal is the server's ApiException, so NetCause classifies it (quota → exhausted, 429 → limited, …).
 * NOT run against the real service: tested with a scripted server only.
 */
class GeminiVoiceEngine(
    private val speak: (text: String, voice: String, style: String, rate: Double) -> GeminiSpeech,
    /** the user's preset for "male" / "female" ("" = none chosen) */
    private val preset: (gender: String) -> String,
    /** presets the server offers (empty = any the user chose is sent; the server checks it anyway) */
    private val offered: List<String>,
    /** the fixed voice when a sentence carries no choice */
    private val defaultGender: () -> String,
    private val play: (GeminiAudio, CancelToken) -> Unit,
    private val onSpoken: (GeminiAudio) -> Unit = {},
) : VoiceEngine {
    override val name = "gemini"

    class GeminiAudio(val pcm: ByteArray, val voice: String, val provider: String)

    /** What is asked of the server for this sentence's gender. */
    fun voiceFor(style: VoiceStyle?): String {
        val g = style?.gender ?: defaultGender().let { if (it == "male") "male" else "female" }
        val p = preset(g)
        return if (ApiClient.PRESET.matches(p) && (offered.isEmpty() || p in offered)) p else g
    }

    override fun prepare(text: String, rate: Double): Any = prepare(text, rate, null)

    override fun prepare(text: String, rate: Double, style: VoiceStyle?): Any {
        val r = speak(text, voiceFor(style), styleOf(style), rate.coerceIn(MIN_RATE, MAX_RATE))
        return GeminiAudio(r.pcm, r.voice, r.provider).also(onSpoken)
    }

    override fun play(prepared: Any, cancel: CancelToken) = play.invoke(prepared as GeminiAudio, cancel)
    override fun durationMs(prepared: Any): Long? = (prepared as? GeminiAudio)?.let { it.pcm.size / 48L }

    override fun cacheKey(text: String, rate: Double, style: VoiceStyle?): String =
        VoiceCache.key(name, voiceFor(style), rate.coerceIn(MIN_RATE, MAX_RATE), styleOf(style), text)
    override fun reusable(prepared: Any): Boolean = prepared is GeminiAudio && prepared.pcm.isNotEmpty()
    override fun sizeBytes(prepared: Any): Int = (prepared as? GeminiAudio)?.pcm?.size ?: 0

    companion object {
        const val MIN_RATE = 0.8
        const val MAX_RATE = 1.3
        val STYLES = setOf("natural", "calm", "lively", "serious", "gentle")

        /** Smart Dubbing's expression (Turns.prosody: raised / soft) → the server's short style list; default natural. */
        fun styleOf(style: VoiceStyle?): String = when (style?.expr) { "raised" -> "lively"; "soft" -> "gentle"; else -> "natural" }
    }
}
