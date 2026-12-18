package com.chandyhack.khmerlive.core

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString
import org.json.JSONObject
import java.io.IOException
import java.util.Base64

/**
 * Gemini Live Translate (3.5, EXPERIMENTAL): direct speech-to-speech translation. The twin of
 * app/src/live/protocol.ts and session.ts — keep them in step.
 *
 * Field names follow Google's pages read on 4 Dec 2026 (live-translate guide, api-reference/live).
 * Nothing here was run against the real service in the build environment.
 */
class LiveGrant(
    /** single-use, short-lived; never a permanent key */
    val token: String, val wsUrls: List<String>,
    /** the setup the token is locked to, as JSON text */
    val setup: String, val model: String, val voice: String, val expiresIn: Int, val resumption: Boolean,
    /** 3.6: "replicate" = no preset voice, Google imitates each speaker; "preset" = one voice for everyone */
    val voiceMode: String = "", val voiceGender: String = "", val voiceNote: String = "",
)

sealed class LiveEvent {
    object Ready : LiveEvent()
    /** PCM16LE mono 24 kHz */
    class Audio(val pcm: ByteArray) : LiveEvent()
    class Input(val text: String, val lang: String) : LiveEvent()
    class Output(val text: String) : LiveEvent()
    object Turn : LiveEvent()
    object Interrupted : LiveEvent()
    class GoAway(val ms: Long) : LiveEvent()
    class Handle(val handle: String) : LiveEvent()
    class Usage(val totalTokens: Long) : LiveEvent()
}

object GeminiProtocol {
    const val INPUT_MIME = "audio/pcm;rate=16000"

    fun wsAddress(url: String, token: String): String =
        url + (if (url.contains('?')) "&" else "?") + "access_token=" + java.net.URLEncoder.encode(token, "UTF-8")

    fun setupMessage(setupJson: String): String = JSONObject().put("setup", JSONObject(setupJson)).toString()

    fun audioMessage(pcm: ByteArray, len: Int = pcm.size): String = JSONObject().put("realtimeInput", JSONObject().put("audio",
        JSONObject().put("data", Base64.getEncoder().encodeToString(if (len == pcm.size) pcm else pcm.copyOf(len))).put("mimeType", INPUT_MIME))).toString()

    /** "5s", "4.500s" or a number of seconds → milliseconds; unknown → 0. */
    fun durationMs(v: Any?): Long = when (v) {
        is Number -> maxOf(0L, (v.toDouble() * 1000).toLong())
        is String -> Regex("^(\\d+(?:\\.\\d+)?)s$").find(v.trim())?.let { Math.round(it.groupValues[1].toDouble() * 1000) } ?: 0L
        is JSONObject -> Math.round(v.optDouble("seconds", 0.0) * 1000 + v.optDouble("nanos", 0.0) / 1e6)
        else -> 0L
    }

    /** One server message → the events it carries, in the order they must be handled. Unknown fields are ignored. */
    fun parse(text: String): List<LiveEvent> {
        val m = try { JSONObject(text) } catch (_: Exception) { return emptyList() }
        val out = ArrayList<LiveEvent>()
        if (m.has("setupComplete")) out.add(LiveEvent.Ready)
        m.optJSONObject("serverContent")?.let { sc ->
            sc.optJSONObject("inputTranscription")?.let { t -> t.optString("text", "").takeIf { it.isNotEmpty() }?.let { out.add(LiveEvent.Input(it, t.optString("languageCode", ""))) } }
            sc.optJSONObject("modelTurn")?.optJSONArray("parts")?.let { parts ->
                for (i in 0 until parts.length()) {
                    val d = parts.optJSONObject(i)?.optJSONObject("inlineData")?.optString("data", "") ?: ""
                    if (d.isNotEmpty()) try { out.add(LiveEvent.Audio(Base64.getDecoder().decode(d))) } catch (_: IllegalArgumentException) { }
                }
            }
            sc.optJSONObject("outputTranscription")?.optString("text", "")?.takeIf { it.isNotEmpty() }?.let { out.add(LiveEvent.Output(it)) }
            if (sc.optBoolean("interrupted", false)) out.add(LiveEvent.Interrupted)
            if (sc.optBoolean("turnComplete", false) || sc.optBoolean("generationComplete", false)) out.add(LiveEvent.Turn)
        }
        m.optJSONObject("goAway")?.let { out.add(LiveEvent.GoAway(durationMs(it.opt("timeLeft")))) }
        m.optJSONObject("sessionResumptionUpdate")?.let { r ->
            val h = r.optString("newHandle", "")
            if (r.optBoolean("resumable", true) && h.isNotEmpty()) out.add(LiveEvent.Handle(h))
        }
        m.optJSONObject("usageMetadata")?.let { u -> if (u.has("totalTokenCount")) out.add(LiveEvent.Usage(u.optLong("totalTokenCount"))) }
        return out
    }

    /** Does this refusal text mean "allowance used up"? (Google documents 429 RESOURCE_EXHAUSTED; close codes are not documented.) */
    fun looksLikeQuota(reason: String): Boolean = Regex("RESOURCE_EXHAUSTED|quota|rate.?limit|\\b429\\b|\\b402\\b|billing", RegexOption.IGNORE_CASE).containsMatchIn(reason)
}

/**
 * Turns the two streams of text fragments into numbered subtitle lines, each exactly once. A line ends when the
 * model says its turn is complete, or — a continuous translation may never say so — when the Khmer text ends a
 * sentence and is long enough, or the line is old.
 */
class TranscriptAssembler(
    firstId: Int = 1, private val minChars: Int = 40, private val maxChars: Int = 220, private val maxAgeMs: Long = 12_000,
    private val emit: (id: Int, src: String, khmer: String, lang: String, done: Boolean) -> Unit,
) {
    private var id = firstId - 1
    private var src = StringBuilder(); private var text = StringBuilder(); private var lang = ""
    private var startedAt = 0L
    private var open = false
    val currentId: Int get() = if (open) id else id + 1

    private fun begin(now: Long) { if (!open) { open = true; id++; src = StringBuilder(); text = StringBuilder(); startedAt = now } }
    private fun out(done: Boolean) = emit(id, src.toString().trim(), text.toString().trim(), lang, done)

    @Synchronized fun input(t: String, l: String, now: Long) { begin(now); src.append(t); if (l.isNotEmpty()) lang = l; out(false) }

    @Synchronized fun output(t: String, now: Long) {
        begin(now); text.append(t)
        val s = text.toString().trimEnd()
        val end = s.isNotEmpty() && s.last() in "។៕.!?…"
        if ((end && s.length >= minChars) || s.length >= maxChars || now - startedAt >= maxAgeMs) cut() else out(false)
    }

    /** The model's turn is over, or the connection is being replaced: close the line that is open. */
    @Synchronized fun cut() {
        if (!open) return
        open = false
        if (src.isNotBlank() || text.isNotBlank()) out(true)
    }
}

interface LiveSocket { fun send(text: String); fun close() }
interface LiveSocketListener { fun onOpen(); fun onMessage(text: String); fun onClosed(code: Int, reason: String) }
/** Everything in a LiveSession runs on one thread, through this. */
interface LiveLoop { fun post(fn: () -> Unit); /** returns a function that cancels it */ fun postDelayed(ms: Long, fn: () -> Unit): () -> Unit }

enum class LiveStop { QUOTA, UNAVAILABLE, NOT_APPROVED, UNAUTHORIZED }

/**
 * One continuous translation session over as many connections as it takes (see app/src/live/session.ts):
 * a fresh single-use token per connection; Google's ten-minute connections are replaced at a quiet moment
 * after its warning, with the sound heard meanwhile kept and sent exactly once; session resumption is asked
 * for and dropped by itself if rejected; three failed connections in a row or a quota refusal stop the
 * engine ([Events.onStop]) and the caller continues with Standard. Nothing here selects a paid service.
 *
 * 3.6.1 (continuous Live media, after "it stops after about five minutes"):
 *  - A dropped network is not a failure of the engine: it waits (1, 2, 4 … 15 s) as long as the user lets it
 *    run, state "offline", and comes back by itself. Before, three quick tries without network ended Gemini.
 *  - The count of failures starts again after a connection that worked for [STABLE_MS]. Before, it was reset
 *    only after the FIRST connection, so three unrelated hiccups over an hour ended the engine.
 *  - Google's warning (GoAway) and the end of its 60-minute translate session are answered with a NEW session
 *    (no resumption handle): resuming a session that has reached its limit is refused again at once. A
 *    resumption handle is still used after an unexpected drop; if the resumed session is refused, a new one starts.
 *  - Google closes a session after 120 s without sound. With no sound for [IDLE_MS] the session is not
 *    reopened until sound comes back (state "idle"), instead of minting a token every two minutes.
 *  - [Stats.log] keeps the last interruptions: when, why, and whether and how fast it recovered.
 */
class LiveSession(
    /** asks the server for a token; throws ApiException (refusal) or IOException (no connection). Runs on the loop thread. */
    private val grant: (handle: String, resumption: Boolean) -> LiveGrant,
    private val open: (url: String, l: LiveSocketListener) -> LiveSocket,
    private val loop: LiveLoop,
    private val events: Events,
    private val now: () -> Long = { System.currentTimeMillis() },
    /** 3.6.1: does the device have a network right now (ConnectivityManager)? A connection that fails while it does
     *  is Gemini being unreachable and counts toward the fallback to Standard; without one it is only waiting. */
    private val online: () -> Boolean = { true },
) {
    interface Events {
        fun onEvent(e: LiveEvent)
        /** "connecting" | "live" | "reconnecting" */
        fun onState(state: String)
        fun onStop(why: LiveStop, resetAt: Long, detail: String)
    }

    class Stats {
        @Volatile var state = "idle"; @Volatile var model = ""; @Volatile var voice = ""
        @Volatile var voiceMode = ""; @Volatile var voiceGender = ""; @Volatile var voiceNote = ""
        @Volatile var connects = 0; @Volatile var reconnections = 0; @Volatile var lastClose = ""
        /** "used" | "not_offered" | "rejected" | "unknown" */
        @Volatile var resumption = "unknown"
        @Volatile var droppedMs = 0L
        /** Google's own count for this connection, when it sends one (-1 = never sent) */
        @Volatile var reportedTokens = -1L
        @Volatile var sentSeconds = 0.0
        /** 3.6.1: interruptions that were recovered, connections lost to the network, and the last few events (no text, no token) */
        @Volatile var recoveries = 0; @Volatile var outages = 0; @Volatile var freshSessions = 0
        private val events = ArrayList<String>()
        @Synchronized fun log(at: Long, what: String) { events.add(clock(at) + " " + what); while (events.size > 8) events.removeAt(0) }
        @Synchronized fun log(): String = events.joinToString(" | ")
        private fun clock(at: Long): String = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(java.util.Date(at))
    }
    val stats = Stats()

    private var sock: LiveSocket? = null
    private var ready = false
    private var closed = false
    private var handle = ""
    private var useResumption = true
    private var urlIndex = 0
    private var urlProven = false
    private var failures = 0
    private val buffer = ArrayDeque<ByteArray>()
    private var cancelSetup: (() -> Unit)? = null
    private var cancelRetry: (() -> Unit)? = null
    private var cancelDrain: (() -> Unit)? = null
    private var draining = false
    // 3.6.1
    private var netWaitMs = 0L
    private var lastAudioAt = 0L
    private var dormant = false
    private var downSince = 0L
    private var downWhy = ""
    private var resumedTry = false

    fun start() = loop.post { lastAudioAt = now(); setState("connecting"); connect() }

    /** PCM16LE mono 16 kHz, one 100 ms frame. Any thread. */
    fun sendAudio(pcm: ByteArray) = loop.post {
        if (closed) return@post
        lastAudioAt = now()
        // sound again after a long quiet stretch: reopen the session now (the frames wait in the buffer)
        if (dormant) { dormant = false; stats.log(now(), "sound again: reconnecting"); setState("reconnecting"); connect() }
        val s = sock
        if (ready && s != null && !draining) { s.send(GeminiProtocol.audioMessage(pcm)); stats.sentSeconds += FRAME_MS / 1000.0; return@post }
        buffer.addLast(pcm)
        if (buffer.size > MAX_BUFFER) { buffer.removeFirst(); stats.droppedMs += FRAME_MS }
    }

    fun close() = loop.post { shutdown() }

    private fun shutdown() {
        if (closed) return
        closed = true
        cancelSetup?.invoke(); cancelRetry?.invoke(); cancelDrain?.invoke()
        drop()
        stats.state = "stopped"
    }

    private fun setState(s: String) { stats.state = s; events.onState(s) }
    private fun drop() { val s = sock; sock = null; ready = false; try { s?.close() } catch (_: Exception) { } }
    private fun stop(why: LiveStop, resetAt: Long, detail: String) { if (closed) return; shutdown(); events.onStop(why, resetAt, detail) }

    private fun connect() {
        if (closed) return
        val g = try { grant(if (useResumption) handle else "", useResumption) } catch (e: ApiException) {
            when {
                e.code == "free_exhausted" || e.code == "limit_reached" -> stop(LiveStop.QUOTA, e.resetAt, e.code)
                e.code == "not_approved" -> stop(LiveStop.NOT_APPROVED, 0, e.code)
                e.unauthorized -> stop(LiveStop.UNAUTHORIZED, 0, e.code)
                // 4.1.1: a per-minute limit (or the server asking to wait) is waited out as asked, never counted as a failure
                e.temporary || e.status == 429 -> waitAsked(NetCause.askedWaitMs(e, now()), "token: HTTP ${e.status} ${e.code}")
                e.status >= 500 && e.code != "provider_unavailable" -> failed("token: HTTP ${e.status}")
                else -> stop(LiveStop.UNAVAILABLE, 0, e.code)
            }
            return
        } catch (e: Exception) {
            // 4.1.1: no answer from the Khmer Live server is not a failure of Gemini (Standard could not reach it either):
            // wait and try again. "offline" only when Android reports no network; otherwise the server is unreachable.
            offline(if (online()) "token: server not reachable" else "token: no connection", state = if (online()) "unreachable" else "offline"); return
        }
        if (closed) return
        stats.model = g.model; stats.voice = g.voice
        stats.voiceMode = g.voiceMode.ifEmpty { if (g.voice.isEmpty()) "replicate" else "preset" }; stats.voiceGender = g.voiceGender; stats.voiceNote = g.voiceNote
        if (!g.resumption) { useResumption = false; if (stats.resumption == "unknown") stats.resumption = "not_offered" }
        val url = g.wsUrls.getOrNull(minOf(urlIndex, g.wsUrls.size - 1)) ?: run { stop(LiveStop.UNAVAILABLE, 0, "no address"); return }
        var mine: LiveSocket? = null
        var gotReady = false; var readyAt = 0L
        val listener = object : LiveSocketListener {
            override fun onOpen() = loop.post { if (sock === mine) mine?.send(GeminiProtocol.setupMessage(g.setup)) }
            override fun onMessage(text: String) = loop.post {
                if (sock !== mine) return@post
                for (e in GeminiProtocol.parse(text)) {
                    when (e) {
                        is LiveEvent.Ready -> {
                            gotReady = true; readyAt = now(); ready = true; urlProven = true
                            if (stats.connects == 1) failures = 0
                            netWaitMs = 0
                            if (downSince > 0) { stats.recoveries++; stats.log(now(), "recovered after ${(now() - downSince + 50) / 100 / 10.0} s ($downWhy)"); downSince = 0 }
                            cancelSetup?.invoke(); cancelSetup = null
                            if (useResumption && handle.isNotEmpty()) stats.resumption = "used"
                            setState("live")
                            // what was heard while the connection was being replaced: sent once, in order
                            while (buffer.isNotEmpty()) { mine?.send(GeminiProtocol.audioMessage(buffer.removeFirst())); stats.sentSeconds += FRAME_MS / 1000.0 }
                            events.onEvent(e)
                        }
                        is LiveEvent.Handle -> handle = e.handle
                        is LiveEvent.Usage -> stats.reportedTokens = e.totalTokens
                        is LiveEvent.GoAway -> onGoAway(e.ms)
                        else -> events.onEvent(e)
                    }
                    if (e is LiveEvent.Turn && draining) replace()
                    if (sock !== mine) break
                }
            }
            override fun onClosed(code: Int, reason: String) = loop.post {
                if (sock !== mine) return@post
                sock = null; ready = false
                stats.lastClose = "$code${if (reason.isNotEmpty()) " " + reason.take(120) else ""}"
                if (GeminiProtocol.looksLikeQuota(reason)) { stats.log(now(), "closed for quota: ${stats.lastClose}"); stop(LiveStop.QUOTA, 0, stats.lastClose); return@post }
                // no HTTP answer at all: the network, not Google's refusal
                val network = code == 0 && !reason.startsWith("HTTP") && !online()
                if (!gotReady && network) { offline("no network: ${stats.lastClose}"); return@post }
                // a resumed session that is refused (it had reached its limit): start a new one, once, before counting a failure
                if (resumedTry && handle.isNotEmpty() && (!gotReady || now() - readyAt < 3000)) {
                    handle = ""; resumedTry = false; stats.freshSessions++; stats.log(now(), "resumed session refused (${stats.lastClose}): new session"); retry(0); return@post
                }
                if (!gotReady) {
                    // refused before the session existed: first without resumption (not documented for this model), then the next address
                    if (useResumption && g.resumption) { useResumption = false; handle = ""; stats.resumption = "rejected"; retry(0); return@post }
                    if (!urlProven && urlIndex < g.wsUrls.size - 1) { urlIndex++; useResumption = g.resumption; retry(0); return@post }
                    failed("refused during setup: ${stats.lastClose}")
                    return@post
                }
                events.onEvent(LiveEvent.Turn)
                // …ending again and again right after starting is a refusal, not the time limit
                if (now() - readyAt < 3000) { failed("closed right after setup: ${stats.lastClose}"); return@post }
                if (now() - readyAt >= STABLE_MS) failures = 0 // it worked: earlier hiccups no longer count
                stats.reconnections++
                markDown("closed ${stats.lastClose}")
                // Google's session limit (60 min for translate) or its idle close: a new session, not a resumed one
                if (now() - readyAt >= SESSION_LIMIT_MS || code == 1008) { handle = ""; stats.freshSessions++ }
                // nothing to translate for a while (paused, silent film): reopen only when sound comes back
                if (now() - lastAudioAt >= IDLE_MS) { dormant = true; downSince = 0; stats.log(now(), "no sound for a while: waiting for sound"); setState("idle"); return@post }
                setState("reconnecting")
                retry(0)
            }
        }
        val s = try { open(GeminiProtocol.wsAddress(url, g.token), listener) } catch (e: Exception) { failed("socket could not be opened"); return }
        mine = s; sock = s; ready = false; draining = false
        resumedTry = useResumption && handle.isNotEmpty()
        stats.connects++
        cancelSetup = loop.postDelayed(SETUP_TIMEOUT_MS) { if (sock === s && !ready) { stats.lastClose = "no answer to setup"; drop(); if (!online()) offline("no network: no answer to setup") else failed("no answer to setup") } }
    }

    private fun markDown(why: String) { if (downSince == 0L) { downSince = now(); downWhy = why } }

    /** 3.6.1: no network. Wait and try again for as long as the user lets the translation run; never ends the engine. */
    private fun offline(detail: String, state: String = "offline") {
        if (closed) return
        if (downSince == 0L || netWaitMs == 0L) { stats.outages++; stats.log(now(), detail) }
        markDown(detail)
        netWaitMs = if (netWaitMs == 0L) 1000 else minOf(MAX_NET_WAIT_MS, netWaitMs * 2)
        setState(state)
        retry(netWaitMs)
    }

    /** 4.1.1: the server asked to wait (Retry-After / a per-minute limit): wait that long (at least 2 s), then a new token. */
    private fun waitAsked(ms: Long, detail: String) {
        if (closed) return
        stats.log(now(), "waiting ${(maxOf(ms, 2000L) + 500) / 1000} s: $detail")
        markDown(detail)
        setState("waiting")
        retry(maxOf(ms, 2000L))
    }

    private fun failed(detail: String) {
        if (closed) return
        markDown(detail)
        stats.log(now(), "failed: $detail")
        failures++
        if (failures >= 3) { stop(LiveStop.UNAVAILABLE, 0, detail); return }
        setState(if (urlProven) "reconnecting" else "connecting")
        retry(if (failures == 1) 500 else 1500)
    }

    private fun retry(ms: Long) {
        if (closed) return
        cancelRetry?.invoke()
        cancelRetry = loop.postDelayed(ms) { cancelRetry = null; connect() }
    }

    /** Google will end this connection soon: replace it at the next quiet moment, at the latest shortly before the deadline. */
    private fun onGoAway(ms: Long) {
        if (draining || closed) return
        draining = true
        cancelDrain = loop.postDelayed(maxOf(0L, minOf(4000L, (if (ms > 0) ms else 4000L) - 1500L))) { cancelDrain = null; replace() }
    }

    private fun replace() {
        if (closed || !draining) return
        cancelDrain?.invoke(); cancelDrain = null
        drop()
        // the server is ending this session (translate: at its 60-minute limit): continue in a NEW session
        handle = ""; stats.freshSessions++
        markDown("Google's GoAway")
        events.onEvent(LiveEvent.Turn)
        stats.reconnections++
        setState("reconnecting")
        connect()
    }

    companion object {
        const val FRAME_MS = 100L; const val MAX_BUFFER = 100; const val SETUP_TIMEOUT_MS = 10_000L
        /** a connection that worked this long clears the count of failures */
        const val STABLE_MS = 30_000L
        /** without any sound for this long, a closed session is reopened only when sound returns (Google closes after 120 s) */
        const val IDLE_MS = 90_000L
        /** a session this old has reached Google's limit (translate: 60 minutes): continue in a new session */
        const val SESSION_LIMIT_MS = 50 * 60_000L
        const val MAX_NET_WAIT_MS = 15_000L
    }
}

/** OkHttp's WebSocket as a LiveSocket. Google's messages are JSON, as text or as binary frames. */
class OkLiveSocket(http: OkHttpClient, url: String, l: LiveSocketListener) : LiveSocket {
    private val ws: WebSocket = http.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
        private var done = false
        private fun closed(code: Int, reason: String) { synchronized(this) { if (done) return; done = true }; l.onClosed(code, reason) }
        override fun onOpen(webSocket: WebSocket, response: Response) = l.onOpen()
        override fun onMessage(webSocket: WebSocket, text: String) = l.onMessage(text)
        override fun onMessage(webSocket: WebSocket, bytes: ByteString) = l.onMessage(bytes.utf8())
        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) { webSocket.close(1000, null); closed(code, reason) }
        override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = closed(code, reason)
        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) =
            // the handshake's HTTP status is the only thing a refused connection tells us; never the URL (it carries the token)
            closed(response?.code ?: 0, if (response != null) "HTTP ${response.code} ${response.message}" else (t as? IOException)?.javaClass?.simpleName ?: "failure")
    })
    override fun send(text: String) { ws.send(text) }
    override fun close() { try { ws.close(1000, null) } catch (_: Exception) { }; ws.cancel() }
}

/** Speech began → first Khmer sound that follows, per stretch of speech (a pause starts a new stretch). */
class LiveDelay(private val quietMs: Long = 700) {
    private var speechAt = 0L; private var answered = true; private var lastSound = 0L
    private val delays = ArrayList<Long>()
    @Volatile var firstAudioMs = -1L; private set
    private var startedAt = 0L

    @Synchronized fun start(now: Long) { startedAt = now; firstAudioMs = -1; speechAt = 0; answered = true; delays.clear() }
    @Synchronized fun frame(now: Long, sound: Boolean) {
        if (!sound) { if (answered && lastSound > 0 && now - lastSound >= quietMs) speechAt = 0; return }
        lastSound = now
        if (speechAt == 0L) { speechAt = now; answered = false }
    }
    @Synchronized fun audio(now: Long) {
        if (firstAudioMs < 0) firstAudioMs = now - startedAt
        if (speechAt != 0L && !answered) { answered = true; delays.add(now - speechAt); if (delays.size > 200) delays.removeAt(0) }
    }
    @Synchronized fun median(): Long? = if (delays.isEmpty()) null else delays.sorted()[delays.size / 2]
    @Synchronized fun samples(): Int = delays.size
}
