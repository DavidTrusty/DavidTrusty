package com.chandyhack.khmerlive.core

/** One way of speaking Khmer (Azure neural voice, the phone's own voice). */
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
}

/** What the pipeline speaks through. */
interface Voice {
    /** null = no voice available for this sentence (subtitles only). Never throws. */
    fun prepare(text: String, rate: Double): Prepared?
    /** 3.6: with the voice chosen for this sentence (null = the engine's own choice). */
    fun prepare(text: String, rate: Double, style: VoiceStyle?): Prepared? = prepare(text, rate)
    fun play(p: Prepared, cancel: CancelToken)
    class Prepared(val engine: VoiceEngine, val data: Any, val durationMs: Long? = null)
}

/**
 * The voice engines the server permitted for this session, best first (api/session.php "tts").
 * An engine that is refused because its free allowance is spent (HTTP 402) is not asked again in
 * this session and the next one takes over — the listener is told. Other failures fall to the next
 * engine for that sentence; three in a row retire the engine too. There is nothing after the last
 * engine: the sentence then stays a subtitle. Nothing here can select a paid service — the list
 * and the tokens come from the server.
 */
class VoiceChain(
    engines: List<VoiceEngine>,
    private val clock: () -> Long = System::currentTimeMillis,
    private val onChange: (from: String, to: String?, why: String) -> Unit,
) : Voice {
    private val active = engines.toMutableList()
    private val strikes = HashMap<String, Int>()
    /** 4.1.1: an engine whose service could not be reached (no answer, 5xx, "unavailable for now") rests until then */
    private val restUntil = HashMap<String, Long>()

    @Synchronized fun current(): String? = active.firstOrNull()?.name

    override fun prepare(text: String, rate: Double): Voice.Prepared? = prepare(text, rate, null)

    override fun prepare(text: String, rate: Double, style: VoiceStyle?): Voice.Prepared? {
        run {
            val now = clock()
            val candidates = synchronized(this) { active.filter { (restUntil[it.name] ?: 0L) <= now || it === active.last() } }
            for (e in candidates) {
                try {
                    val data = e.prepare(text, rate, style)
                    synchronized(this) { strikes[e.name] = 0; restUntil.remove(e.name) }
                    val ms = try { e.durationMs(data) } catch (_: Exception) { null }
                    return Voice.Prepared(e, data, ms)
                } catch (ex: Exception) {
                    val api = ex as? ApiException
                    // 4.1.1: a network drop or a service that is down for now is not a reason to lose the natural voice
                    // for the rest of a long session (it used to be retired after three failed sentences in an outage).
                    // That engine rests for a minute (the next one speaks meanwhile) and is tried again afterwards.
                    val passing = (api == null && ex is java.io.IOException) || (api != null && (api.status >= 500 || api.temporary))
                    if (passing) { synchronized(this) { restUntil[e.name] = clock() + REST_MS }; continue }
                    // the allowance is used up or the server refused this voice: not asked again in this session
                    val quota = api != null && (api.status == 402 || api.status == 403 || api.status == 401)
                    val retire = synchronized(this) {
                        val n = (strikes[e.name] ?: 0) + 1
                        strikes[e.name] = n
                        quota || n >= 3
                    }
                    if (retire) retire(e, api?.code ?: "failed")
                }
            }
        }
        return null // no engine left, or every engine failed for this sentence
    }

    private fun retire(e: VoiceEngine, why: String) {
        val next: String?
        synchronized(this) { if (!active.remove(e)) return; next = active.firstOrNull()?.name }
        onChange(e.name, next, why)
    }

    companion object { const val REST_MS = 60_000L }

    override fun play(p: Voice.Prepared, cancel: CancelToken) {
        try { p.engine.play(p.data, cancel) } catch (ex: Exception) {
            val retire = synchronized(this) { val n = (strikes[p.engine.name] ?: 0) + 1; strikes[p.engine.name] = n; n >= 3 }
            if (retire) retire(p.engine, "failed")
        }
    }
}
