package com.chandyhack.khmerlive.core

/**
 * 4.2 Smart Voice Manager: which voice provider speaks each sentence (docs/VOICE_MANAGER_4.2.md §2). Kept identical
 * to app/src/core/voiceRouter.ts; both pass docs/voice-router-vectors.json.
 *
 *  - Each sentence is spoken by the first READY provider of [order] (the user's `voiceOrder` intersected with what the
 *    server allows for this session, `device` last unless the user put it first).
 *  - A failed sentence tries the next provider, each provider at most once per sentence: never lost, never looped.
 *  - A failure moves the provider into a state with a time (resting / limited / exhausted) or turns it off for the
 *    session. There is no background polling: a later sentence that finds the time passed simply tries it again
 *    ("automatic recovery", no extra request).
 *  - Switching = the provider that spoke differs from the one that spoke before. The listener is told once per switch.
 *  - Nothing here touches capture, recognition, translation or subtitles: only the voice stage.
 *
 * Also the session's in-memory audio cache (§4): audio a provider made is reused for a replay or the same sentence
 * again, without a new request. Memory only, cleared by [close]. Text with no letters (♪, "[music]") is not voiced.
 */
class VoiceRouter(
    engines: List<VoiceEngine>,
    /** the user's `voiceOrder` (read at every sentence, so a change in Settings applies to the next sentence) */
    private val userOrder: () -> List<String>,
    /** api/session.php `tts`: the providers the server allows for this session */
    private val allowed: List<String>,
    private val clock: () -> Long = System::currentTimeMillis,
    /** why a provider failed (the service passes Reachability.classify: never "offline" without proof) */
    private val classify: (Throwable) -> NetCause = { NetCause.classify(it) },
    /** the absolute time the server named (Retry-After / resetAt), or null when it named none */
    private val askedUntil: (Throwable, Long) -> Long? = ::serverUntil,
    private val listener: Listener = object : Listener {},
    private val cache: VoiceCache? = VoiceCache(),
) : Voice {
    enum class State(val wire: String) { READY("ready"), RESTING("resting"), LIMITED("limited"), EXHAUSTED("exhausted"), OFF("off") }

    interface Listener {
        /** the provider that speaks changed ([from] null = nothing had spoken before). [why] = why [from] did not speak */
        fun onSwitch(from: String, to: String, why: SwitchReason) {}
        /** [id] spoke [chars] characters; [synthesised] false = from the session cache (no request was made) */
        fun onSpoke(id: String, chars: Int, synthesised: Boolean) {}
        /** [id] entered [state] (READY after a recovery too); [cause] = the classified failure (null for READY) */
        fun onState(id: String, state: State, untilMs: Long, cause: NetCause?) {}
        /** no provider could speak this sentence (it stays a subtitle) */
        fun onNoVoice() {}
    }

    /** The reason class a switch notice names (contract §2: quota / limit / outage / not set up), or BACK (recovered). */
    enum class SwitchReason(val wire: String) { QUOTA("quota"), LIMIT("limit"), OUTAGE("outage"), NOT_SET_UP("not_set_up"), BACK("back") }

    class Status(val id: String, val state: State, val untilMs: Long)
    class Outcome(val spoke: String?, val switched: Boolean)

    private val engines: Map<String, VoiceEngine> = engines.associateBy { it.name }
    private class Slot(var state: State = State.READY, var until: Long = 0L, var cause: NetCause? = null)
    private val slots = HashMap<String, Slot>()
    private var lastSpoke: String? = null
    /** remembered voice choice per text, so a replay of a line uses the voice it was first spoken with */
    private val styles = object : LinkedHashMap<String, VoiceStyle>(16, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, VoiceStyle>?) = size > 60
    }
    @Volatile var switches = 0; private set
    @Volatile var lastOutcome: Outcome? = null; private set
    @Volatile private var closed = false

    /** The providers in the order they are tried now: user order ∩ server list ∩ engines this phone could build. */
    fun order(): List<String> = effectiveOrder(userOrder(), allowed).filter { it in engines }

    /** The state of [id] at [now]; a state whose time has passed reads READY. Unknown ids read OFF. */
    @Synchronized fun state(id: String, now: Long = clock()): State {
        if (id !in engines) return State.OFF
        val s = slots[id] ?: return State.READY
        return if (s.state != State.OFF && s.state != State.READY && now >= s.until) State.READY else s.state
    }

    @Synchronized fun untilMs(id: String, now: Long = clock()): Long = if (state(id, now).let { it == State.READY || it == State.OFF }) 0L else slots[id]?.until ?: 0L

    fun statuses(now: Long = clock()): List<Status> = order().map { Status(it, state(it, now), untilMs(it, now)) }

    /** The provider the next sentence would try first (null = none can speak now). */
    fun current(now: Long = clock()): String? = order().firstOrNull { state(it, now) == State.READY }

    @Synchronized fun lastSpoke(): String? = lastSpoke

    override fun prepare(text: String, rate: Double): Voice.Prepared? = prepare(text, rate, null)

    override fun prepare(text: String, rate: Double, style: VoiceStyle?): Voice.Prepared? = speak(text, rate, style, replay = false)

    /** A replay asked for by the listener: the audio kept for this text is used whatever speed it was made at. */
    override fun prepareReplay(text: String, rate: Double, style: VoiceStyle?): Voice.Prepared? = speak(text, rate, style, replay = true)

    private fun speak(text: String, rate: Double, styleIn: VoiceStyle?, replay: Boolean): Voice.Prepared? {
        if (closed) return null
        // §4: no voice for non-speech (♪, "[music]", punctuation only): no request, no state change, no switch
        if (!VoiceText.hasSpeech(text)) { lastOutcome = Outcome(null, false); return null }
        val style = synchronized(this) { styleIn?.also { styles[text] = it } ?: styles[text] }
        for (id in order()) {
            val now = clock()
            if (state(id, now) != State.READY) continue
            val e = engines[id] ?: continue
            noteReady(id, now)
            // the session cache first: no request at all
            val key = try { e.cacheKey(text, rate, style) } catch (_: Exception) { null }
            val hit = cache?.let { c -> (if (key != null) c.get(key) else null) ?: if (replay) c.getByText(id, text) else null }
            if (hit != null && e.reusable(hit)) {
                spoke(id, text, synthesised = false)
                return Voice.Prepared(e, hit, durationOf(e, hit))
            }
            try {
                val data = e.prepare(text, rate, style)
                if (key != null && cache != null && !closed) cache.put(key, id, text, data) { d -> try { e.sizeBytes(d) } catch (_: Exception) { 0 } }
                spoke(id, text, synthesised = true)
                return Voice.Prepared(e, data, durationOf(e, data))
            } catch (ex: Exception) {
                if (ex is InterruptedException) throw ex
                failed(id, ex)
            }
        }
        lastOutcome = Outcome(null, false)
        try { listener.onNoVoice() } catch (_: Exception) { }
        return null
    }

    private fun durationOf(e: VoiceEngine, data: Any): Long? = try { e.durationMs(data) } catch (_: Exception) { null }

    /** A provider whose time had passed is READY again: say so once (the next success confirms it). */
    private fun noteReady(id: String, now: Long) {
        val was = synchronized(this) {
            val s = slots[id] ?: return
            if (s.state == State.READY || s.state == State.OFF || now < s.until) return
            val w = s.state; s.state = State.READY; s.until = 0L; s.cause = null; w
        }
        if (was != State.READY) try { listener.onState(id, State.READY, 0L, null) } catch (_: Exception) { }
    }

    private fun spoke(id: String, text: String, synthesised: Boolean) {
        val from: String?
        val switched: Boolean
        val why: SwitchReason
        synchronized(this) {
            slots[id]?.let { it.state = State.READY; it.until = 0L; it.cause = null }
            from = lastSpoke
            switched = from != null && from != id
            why = if (switched) reasonFor(from!!) else SwitchReason.BACK
            lastSpoke = id
            if (switched) switches++
        }
        lastOutcome = Outcome(id, switched)
        try { listener.onSpoke(id, text.length, synthesised) } catch (_: Exception) { }
        if (switched) try { listener.onSwitch(from!!, id, why) } catch (_: Exception) { }
    }

    /** Why [from] did not speak this sentence (its state now), as the notice names it. */
    private fun reasonFor(from: String): SwitchReason {
        val s = slots[from] ?: return SwitchReason.BACK
        return when (s.state) {
            State.EXHAUSTED -> SwitchReason.QUOTA
            State.LIMITED -> SwitchReason.LIMIT
            State.RESTING -> SwitchReason.OUTAGE
            State.OFF -> SwitchReason.NOT_SET_UP
            State.READY -> SwitchReason.BACK
        }
    }

    private fun failed(id: String, ex: Exception) {
        val now = clock()
        val cause = if (ex is AzureRefusal && ex.kind != AzureRefusal.ERROR) NetCause.PROVIDER else try { classify(ex) } catch (_: Exception) { NetCause.SERVER }
        val asked = try { askedUntil(ex, now) } catch (_: Exception) { null }
        val (state, until) = next(cause, asked, now)
        synchronized(this) { slots.getOrPut(id) { Slot() }.let { it.state = state; it.until = until; it.cause = cause } }
        try { listener.onState(id, state, until, cause) } catch (_: Exception) { }
    }

    override fun play(p: Voice.Prepared, cancel: CancelToken) {
        // a playback failure is local (the phone's audio output), not the provider's: nothing changes state
        try { p.engine.play(p.data, cancel) } catch (_: Exception) { }
    }

    /** Session end: the kept audio is dropped (never written anywhere). */
    fun close() { closed = true; cache?.clear(); synchronized(this) { styles.clear() } }

    fun cacheStats(): VoiceCache.Stats? = cache?.stats()

    companion object {
        const val REST_MS = 60_000L
        const val MIN_LIMIT_MS = 2_000L
        const val MAX_WAIT_MS = 15 * 60_000L
        val PROVIDERS = listOf("azure", "gemini", "device")
        val DEFAULT_ORDER = listOf("azure", "gemini", "device")

        /**
         * The user's order made usable: known ids, no repeats, the server's other allowed providers appended (the user
         * reorders, never removes), and `device` last unless the user put it first on purpose. Then ∩ [allowed].
         */
        fun effectiveOrder(user: List<String>, allowed: List<String>): List<String> {
            val u = user.filter { it in PROVIDERS }.distinct().ifEmpty { DEFAULT_ORDER }
            val all = (u + DEFAULT_ORDER).distinct()
            val ordered = if (all.first() == "device") all else all.filter { it != "device" } + "device"
            return ordered.filter { it in allowed }
        }

        /** The state a failure leads to, and until when (§2). */
        fun next(cause: NetCause, askedUntil: Long?, now: Long): Pair<State, Long> = when (cause) {
            NetCause.OFFLINE, NetCause.UNREACHABLE, NetCause.SERVER, NetCause.PROVIDER ->
                State.RESTING to maxOf(now + REST_MS, askedUntil ?: 0L).coerceAtMost(now + MAX_WAIT_MS)  // at least a minute (rule 24)
            NetCause.RATE_LIMIT -> State.LIMITED to (askedUntil ?: 0L).coerceIn(now + MIN_LIMIT_MS, now + MAX_WAIT_MS)
            // the allowance comes back at the server's reset time (next day / month): not capped. Unknown → look again in 15 min
            NetCause.QUOTA -> State.EXHAUSTED to (askedUntil?.takeIf { it > now } ?: (now + MAX_WAIT_MS))
            NetCause.AUTH, NetCause.NOT_APPROVED, NetCause.CONFIG -> State.OFF to 0L
        }

        /** Retry-After / resetAt of a server refusal as an absolute time (ms), null when the server named none. */
        fun serverUntil(e: Throwable, now: Long): Long? {
            if (e !is ApiException) return null
            val reset = if (e.resetAt > 0) e.resetAt * 1000 else 0L
            val after = if (e.retryAfterMs > 0) now + e.retryAfterMs else 0L
            return maxOf(reset, after).takeIf { it > 0 }
        }

        /** voiceOrder as stored ("azure,gemini,device") → list; invalid → the default. */
        fun parseOrder(s: String): List<String> = s.split(',').map { it.trim() }.filter { it in PROVIDERS }.distinct().ifEmpty { DEFAULT_ORDER }
    }
}

/** §4: what is not voiced. Android-free, identical to the website's rule. */
object VoiceText {
    private val MUSIC = Regex("[♪♫♬♩🎵🎶]")
    private val BRACKETED = Regex("\\[[^\\]]{0,40}\\]|\\([^)]{0,40}\\)|（[^）]{0,40}）")

    /** True when [text] has at least one letter after removing music signs and bracketed noise ("[music]", "(applause)"). */
    fun hasSpeech(text: String): Boolean {
        val t = BRACKETED.replace(MUSIC.replace(text, " "), " ")
        return t.any { Character.isLetter(it) }
    }
}

/**
 * §4: audio kept for the running session, in memory only: at most [maxEntries] sentences and [maxBytes] (LRU).
 * Key = (provider, voice, rate, style, text); boost is applied at playback, so it is not part of the key.
 */
class VoiceCache(private val maxEntries: Int = 40, private val maxBytes: Long = 8L * 1024 * 1024) {
    private class Entry(val provider: String, val text: String, val data: Any, val size: (Any) -> Int)
    class Stats(val entries: Int, val bytes: Long, val hits: Int, val misses: Int)

    private val map = LinkedHashMap<String, Entry>(16, 0.75f, true)
    private var hits = 0
    private var misses = 0

    @Synchronized fun get(key: String): Any? {
        val e = map[key]
        if (e == null) misses++ else hits++
        return e?.data
    }

    /** The newest audio [provider] made for exactly [text] (any speed): used for an explicit replay. */
    @Synchronized fun getByText(provider: String, text: String): Any? {
        val e = map.entries.lastOrNull { it.value.provider == provider && it.value.text == text }?.let { map[it.key] }
        if (e != null) hits++
        return e?.data
    }

    @Synchronized fun put(key: String, provider: String, text: String, data: Any, size: (Any) -> Int) {
        map[key] = Entry(provider, text, data, size)
        trim()
    }

    @Synchronized fun bytes(): Long = map.values.sumOf { it.size(it.data).toLong() }
    @Synchronized fun size(): Int = map.size
    @Synchronized fun clear() { map.clear() }
    @Synchronized fun stats(): Stats = Stats(map.size, bytes(), hits, misses)

    private fun trim() {
        while (map.size > maxEntries) map.remove(map.keys.first())
        // the newest entry always stays, even alone over the limit (it is being played now)
        while (map.size > 1 && bytes() > maxBytes) map.remove(map.keys.first())
    }

    companion object {
        fun key(provider: String, voice: String, rate: Double, style: String, text: String): String =
            "$provider\u0000$voice\u0000${Math.round(rate * 100)}\u0000$style\u0000$text"
    }
}

/**
 * 4.2: Azure refused one synthesis (the request reached Azure). [kind] as usage.php takes it: quota | rate | auth | error.
 * The engine reports it, asks token.php for a token of another resource (`avoid`) and tries the sentence once more.
 */
class AzureRefusal(val kind: String, val code: String) : java.io.IOException("Azure voice refused: $code ($kind)") {
    companion object {
        const val QUOTA = "quota"; const val RATE = "rate"; const val AUTH = "auth"; const val ERROR = "error"

        /**
         * The Speech SDK's cancellation code (by name) and details → kind, or null when it is not about the resource
         * (a bad request, a runtime error on the phone).
         */
        fun kindOf(code: String, details: String): String? {
            val quota = details.contains("quota", ignoreCase = true)
            return when (code) {
                "TooManyRequests" -> if (quota) QUOTA else RATE
                "Forbidden" -> if (quota) QUOTA else AUTH
                "AuthenticationFailure" -> AUTH
                "ConnectionFailure", "ServiceTimeout", "ServiceError", "ServiceUnavailable" -> ERROR
                else -> null
            }
        }

        /**
         * One sentence on Azure: [attempt] with the current token; when Azure refuses it, [tokens] reports the refusal,
         * drops the token and asks for one of another resource, and the SAME sentence is tried once more. A refusal of
         * token.php itself (402 / 429 / 503) is thrown as it is: that is what moves the azure provider out of READY.
         */
        fun <T> withRetry(tokens: AzureTokenCache, attempt: (AzureToken) -> T): T {
            val first = tokens.get()
            try { return attempt(first) } catch (r: AzureRefusal) {
                tokens.refused(first, r.kind)
                val second = tokens.get()
                try { return attempt(second) } catch (r2: AzureRefusal) { tokens.refused(second, r2.kind); throw r2 }
            }
        }
    }
}
