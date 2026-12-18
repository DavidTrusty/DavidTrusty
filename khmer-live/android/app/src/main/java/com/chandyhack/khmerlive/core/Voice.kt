package com.chandyhack.khmerlive.core

/** One way of speaking Khmer (Azure neural voice, Gemini voice, the phone's own voice). 4.2: chosen per sentence by [VoiceRouter]. */
interface VoiceEngine {
    val name: String
    /** Fetches/prepares the audio for [text]. Throws when the engine cannot do it (ApiException for a server refusal). */
    @Throws(Exception::class)
    fun prepare(text: String, rate: Double): Any
    /** 3.6: the same with the voice of this sentence (male / female, pitch variant). Engines with one voice ignore it. */
    @Throws(Exception::class)
    fun prepare(text: String, rate: Double, style: VoiceStyle?): Any = prepare(text, rate)
    /** Plays what [prepare] returned and returns when it has finished or [cancel] fired. */
    @Throws(Exception::class)
    fun play(prepared: Any, cancel: CancelToken)
    /** Real speaking time of what [prepare] returned, when the engine knows it (null = unknown). */
    fun durationMs(prepared: Any): Long? = null

    // ---- 4.2: the session's in-memory audio cache (VoiceCache). Engines that make no request keep the defaults.
    /** The cache key of this sentence (provider, voice, rate, style, text), or null = never cached. */
    fun cacheKey(text: String, rate: Double, style: VoiceStyle?): String? = null
    /** True when [prepared] may be played again (whole and without error). */
    fun reusable(prepared: Any): Boolean = false
    /** Memory held by [prepared], for the cache's 8 MB bound. */
    fun sizeBytes(prepared: Any): Int = 0
}

/** What the pipeline speaks through. */
interface Voice {
    /** null = no voice available for this sentence (subtitles only). Never throws. */
    fun prepare(text: String, rate: Double): Prepared?
    /** 3.6: with the voice chosen for this sentence (null = the engine's own choice). */
    fun prepare(text: String, rate: Double, style: VoiceStyle?): Prepared? = prepare(text, rate)
    /** 4.2: a replay the listener asked for: audio already made for this text may be reused whatever its speed. */
    fun prepareReplay(text: String, rate: Double, style: VoiceStyle?): Prepared? = prepare(text, rate, style)
    fun play(p: Prepared, cancel: CancelToken)
    class Prepared(val engine: VoiceEngine, val data: Any, val durationMs: Long? = null)
}

