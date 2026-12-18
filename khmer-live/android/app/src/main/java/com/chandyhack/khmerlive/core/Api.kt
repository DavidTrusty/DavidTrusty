package com.chandyhack.khmerlive.core

import okhttp3.Call
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import org.json.JSONArray
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.util.Base64
import java.util.concurrent.TimeUnit

/** A refusal from the backend. [code] is what the app explains to the user. */
class ApiException(
    val status: Int, val code: String, val resetAt: Long = 0, message: String = "",
    /** what the server's Retry-After header asked for (0 = nothing said) */
    val retryAfterMs: Long = 0,
    /** 4.1.1: the server's own word for what failed ("provider_error", "rate_limit"; "" from older servers) */
    val serverCause: String = "",
) : Exception("$code (HTTP $status) $message".trim()) {
    /**
     * 3.6.1: a refusal that passes by itself within minutes (a per-minute limit, a provider's short cooldown):
     * the session waits and goes on. Before 3.6.1 an older server answered these with 402 free_exhausted and a
     * reset only seconds away, and the whole Live Media session stopped after about five minutes.
     */
    val temporary: Boolean get() = isTemporary(status, code, resetAt, System.currentTimeMillis())
    /** how long to wait before asking again: what the server said, at most [BRIEF_WAIT_MS] */
    val waitMs: Long get() = maxOf(retryAfterMs, if (resetAt > 0) resetAt * 1000 - System.currentTimeMillis() else 0L).coerceIn(0L, BRIEF_WAIT_MS)
    /** The session must stop and say why; retrying or switching service would be wrong. */
    val fatal: Boolean get() = NetCause.classifyApi(this).stops
    /** 4.1.1: what kind of failure this is ([NetCause]) */
    val netCause: NetCause get() = NetCause.classifyApi(this)
    val unauthorized: Boolean get() = status == 401 || code == "unauthorized"

    companion object {
        val STOP_CODES = setOf("free_exhausted", "limit_reached", "not_approved", "unauthorized", "provider_unavailable", "https_required")
        /** the same limit as the server's KL_BRIEF_WAIT and the web's BRIEF_WAIT_MS */
        const val BRIEF_WAIT_MS = 15 * 60_000L

        fun isTemporary(status: Int, code: String, resetAt: Long, nowMs: Long): Boolean = when {
            code == "rate_limited" || (status == 429 && code !in STOP_CODES) -> true
            code == "free_exhausted" || code == "limit_reached" -> resetAt > 0 && resetAt * 1000 - nowMs in -60_000L..BRIEF_WAIT_MS
            else -> false
        }

        fun from(status: Int, body: String, retryAfterMs: Long = 0): ApiException {
            var code = "http_$status"; var reset = 0L; var msg = ""; var cause = ""; var after = retryAfterMs
            try {
                val j = JSONObject(body)
                code = j.optString("error", code).ifEmpty { code }
                reset = j.optLong("resetAt", 0)
                msg = j.optString("message", "")
                cause = j.optString("cause", "")
                // 4.1.1: some hosts drop the Retry-After header; the body carries the same number
                if (after <= 0) after = j.optLong("retryAfter", 0).coerceIn(0L, 86_400L) * 1000
            } catch (_: Exception) { /* not JSON */ }
            return ApiException(status, code, reset, msg, after, cause)
        }
    }
}

/** The translation stream ended without a valid trailer, or the trailer reports an error. Worth one retry. */
class TranslateException(message: String) : IOException(message)

/** Lets another thread abandon a request that belongs to a clip the listener already left. */
class CancelToken {
    @Volatile var cancelled = false
        private set
    private var hook: (() -> Unit)? = null

    fun cancel() {
        val h: (() -> Unit)?
        synchronized(this) { cancelled = true; h = hook; hook = null }
        h?.invoke()
    }

    fun onCancel(h: () -> Unit) {
        val now = synchronized(this) { if (cancelled) true else { hook = h; false } }
        if (now) h()
    }
}

data class SessionInfo(
    val simulated: Boolean, val mode: String, val modeCeiling: String,
    val stt: String, val translate: String,
    /** voice engines the server permits, best first: "azure", "device" (others are ignored) */
    val tts: List<String>,
    val azureRegion: String, val voiceFemale: String, val voiceMale: String, val spellNumbers: Boolean,
    /** 3.5: may this session use Gemini Live (public media, free only)? [liveReason] says why not ('' when it may, or with an older server) */
    val liveAvailable: Boolean = false, val liveReason: String = "old_server", val liveModel: String = "", val liveResetAt: Long = 0,
    /** 4.1.1: a fresh device token when the current one expires within 30 days (kept in the encrypted store, never shown) */
    val renewToken: String? = null,
    /** 4.2: the Gemini voice (api/voice.php) for this session: offered when [tts] contains "gemini"; presets the owner listed */
    val geminiVoiceAvailable: Boolean = false, val geminiVoiceReason: String = "old_server",
    val geminiVoices: List<String> = emptyList(), val geminiVoiceFemale: String = "", val geminiVoiceMale: String = "",
)

data class Transcript(val text: String, val language: String, val remainingRequests: Int?, val remainingSource: String?,
    /** the server's name of the recogniser that answered, and the time that service took (3.4 servers) */
    val provider: String? = null, val providerMs: Long? = null)

/** How the last translation went, for diagnostics: no text. */
class TranslateTiming(val provider: String?, val providerMs: Long?, val firstByteMs: Long?)
data class AzureToken(val token: String, val region: String, val expiresInSeconds: Int,
    /** 4.2: which of the owner's Azure resources issued it (an id, never a key), for usage.php `azureRes` / `azureRefused` */
    val res: String = "", val resName: String = "")

/** 4.2: one sentence of the Gemini voice (api/voice.php): raw PCM16LE 24 kHz mono, and who really spoke it (response headers). */
class GeminiSpeech(val pcm: ByteArray, val provider: String, val voice: String)
data class AuthResult(val token: String, val simulated: Boolean)

/** What the pipeline needs from the server. */
interface Backend {
    @Throws(IOException::class, ApiException::class)
    fun transcribe(wav: ByteArray, langHint: String?, previousWords: String?): Transcript

    @Throws(IOException::class, ApiException::class)
    fun translate(text: String, srcLang: String, context: List<Pair<String, String>>, cancel: CancelToken): String

    /** Timing of the translation that just returned on this thread's backend (null = not known). */
    fun lastTranslateTiming(): TranslateTiming? = null
}

/**
 * Reads the body of api/translate.php: the Khmer text as it is generated, then the byte 0x1E and a
 * JSON trailer {"ok":true,…} or {"error":…}. 0x1E never occurs inside a UTF-8 sequence, so the
 * split is done on bytes and survives chunk boundaries in the middle of a Khmer character.
 */
class TranslateStreamParser {
    private val text = ByteArrayOutputStream()
    private val trailer = ByteArrayOutputStream()
    private var inTrailer = false
    var provider: String? = null
        private set
    var providerMs: Long? = null
        private set
    /** true once the first byte of the translation itself arrived */
    val hasText: Boolean get() = text.size() > 0

    fun feed(b: ByteArray, len: Int = b.size) {
        for (i in 0 until len) {
            if (!inTrailer && b[i] == SEPARATOR) inTrailer = true
            else (if (inTrailer) trailer else text).write(b[i].toInt())
        }
    }

    /** The translation so far (may end in an incomplete character while the stream is running). */
    fun textSoFar(): String = text.toString(Charsets.UTF_8.name())

    @Throws(TranslateException::class)
    fun finish(): String {
        if (!inTrailer) throw TranslateException("translation was cut off")
        val j = try { JSONObject(trailer.toString(Charsets.UTF_8.name())) } catch (e: Exception) { throw TranslateException("bad trailer") }
        if (!j.optBoolean("ok", false)) throw TranslateException(j.optString("error", "translate_failed"))
        provider = j.optString("provider", "").ifEmpty { null }
        providerMs = if (j.has("ms")) j.optLong("ms") else null
        return textSoFar().trim()
    }

    companion object { const val SEPARATOR: Byte = 0x1E }
}

/**
 * Client of the PHP backend (khmer-live/server-php/api). The phone holds no provider key: only its
 * device token. Every engine request carries the spending mode — "free" unless the user chose
 * otherwise, and the server can only lower it — and confidential=false (this app is for public media).
 */
class ApiClient(
    private val base: () -> String,
    private val token: () -> String?,
    private val spend: () -> String = { "free" },
    http: OkHttpClient = OkHttpClient(),
    /** 3.7: translation style ("everyday" = Natural) and personal dictionary, read at each request */
    private val register: () -> String = { "everyday" },
    private val glossary: () -> String = { "" },
) : Backend {
    private val http: OkHttpClient = http.newBuilder()
        .connectTimeout(8, TimeUnit.SECONDS).readTimeout(40, TimeUnit.SECONDS).writeTimeout(20, TimeUnit.SECONDS)
        .callTimeout(60, TimeUnit.SECONDS).build()
    private val pingHttp: OkHttpClient = this.http.newBuilder()
        .connectTimeout(5, TimeUnit.SECONDS).readTimeout(5, TimeUnit.SECONDS).callTimeout(7, TimeUnit.SECONDS).build()

    fun url(path: String): String {
        val b = base().trim().trimEnd('/')
        val local = Regex("^http://(127\\.0\\.0\\.1|localhost)(:\\d+)?(/.*)?$").matches(b)
        if (!b.startsWith("https://") && !local) throw ApiException(0, "https_required", 0, "The server address must start with https://")
        return "$b/api/$path"
    }

    private fun request(path: String, auth: Boolean = true): Request.Builder {
        val rb = Request.Builder().url(url(path)).header("Cache-Control", "no-store")
        if (auth) {
            val t = token() ?: throw ApiException(401, "unauthorized")
            // X-KL-Token as well: some shared hosts strip Authorization before PHP sees it
            rb.header("Authorization", "Bearer $t").header("X-KL-Token", t)
        }
        return rb
    }

    private fun ok(res: Response): Response {
        if (!res.isSuccessful) { val body = try { res.body?.string() ?: "" } catch (_: IOException) { "" }; val ra = RetryAfter.parseMs(res.header("Retry-After")); res.close(); throw ApiException.from(res.code, body, ra) }
        return res
    }

    private fun json(req: Request): JSONObject = http.newCall(req).execute().use { res ->
        ok(res)
        try { JSONObject(res.body?.string() ?: "") } catch (e: IOException) { throw e } catch (e: Exception) { throw BadAnswerException("the server did not answer with JSON (HTTP ${res.code})") }
    }

    private fun post(path: String, body: JSONObject, auth: Boolean = true): Request = request(path, auth).post(body.toString().toRequestBody(JSON)).build()

    /** Exchanges the access code typed once for a device token. */
    fun auth(code: String): AuthResult {
        val j = json(post("auth.php", JSONObject().put("code", code.trim()), auth = false))
        val t = j.optString("token", "")
        if (t.isEmpty()) throw IOException("no token in the answer")
        return AuthResult(t, j.optBoolean("simulated", false))
    }

    /** The server decides the engines of this listening session (kind=tv: public media, never confidential). */
    fun session(): SessionInfo {
        val j = json(request("session.php?mode=${spend()}&confidential=0&kind=tv").get().build())
        val az = j.optJSONObject("azure") ?: JSONObject()
        val tts = j.optJSONArray("tts") ?: JSONArray()
        return SessionInfo(
            simulated = j.optBoolean("simulated", false), mode = j.optString("mode", "free"), modeCeiling = j.optString("modeCeiling", "free"),
            stt = j.optString("stt", ""), translate = j.optString("translate", ""),
            tts = (0 until tts.length()).map { tts.optString(it, "") }.filter { it.isNotEmpty() },
            azureRegion = az.optString("region", ""), voiceFemale = az.optString("voiceFemale", "km-KH-SreymomNeural"),
            voiceMale = az.optString("voiceMale", "km-KH-PisethNeural"), spellNumbers = j.optBoolean("spellNumbers", true),
            liveAvailable = j.optJSONObject("geminiLive")?.optBoolean("available", false) ?: false,
            liveReason = j.optJSONObject("geminiLive")?.optString("reason", "") ?: "old_server",
            liveModel = j.optJSONObject("geminiLive")?.optString("model", "") ?: "",
            liveResetAt = j.optJSONObject("geminiLive")?.optLong("resetAt", 0) ?: 0,
            renewToken = j.optString("renewToken", "").takeIf { it.length in 20..2000 && !it.contains(' ') },
            geminiVoiceAvailable = j.optJSONObject("geminiVoice")?.optBoolean("available", false) ?: false,
            geminiVoiceReason = j.optJSONObject("geminiVoice")?.optString("reason", "") ?: "old_server",
            geminiVoices = j.optJSONObject("geminiVoice")?.optJSONArray("voices")?.let { a -> (0 until a.length()).map { a.optString(it, "") }.filter { PRESET.matches(it) } } ?: emptyList(),
            geminiVoiceFemale = j.optJSONObject("geminiVoice")?.optString("voiceFemale", "")?.takeIf { PRESET.matches(it) } ?: "",
            geminiVoiceMale = j.optJSONObject("geminiVoice")?.optString("voiceMale", "")?.takeIf { PRESET.matches(it) } ?: "",
        )
    }

    override fun transcribe(wav: ByteArray, langHint: String?, previousWords: String?): Transcript {
        val rb = request("transcribe.php").post(wav.toRequestBody(WAV))
            .header("X-KL-Spend", spend()).header("X-KL-Confidential", "0")
        if (!langHint.isNullOrEmpty() && Langs.isWireCode(langHint)) rb.header("X-KL-Lang", langHint)
        if (!previousWords.isNullOrEmpty()) rb.header("X-KL-Prompt", Base64.getEncoder().encodeToString(previousWords.toByteArray(Charsets.UTF_8)))
        val j = json(rb.build())
        return Transcript(
            text = j.optString("text", "").trim(), language = j.optString("language", ""),
            remainingRequests = if (j.has("remainingRequests") && !j.isNull("remainingRequests")) j.optInt("remainingRequests") else null,
            remainingSource = if (j.isNull("remainingSource")) null else j.optString("remainingSource", "").ifEmpty { null },
            provider = j.optString("provider", "").ifEmpty { null }, providerMs = if (j.has("ms")) j.optLong("ms") else null,
        )
    }

    @Volatile private var lastTiming: TranslateTiming? = null
    override fun lastTranslateTiming(): TranslateTiming? = lastTiming

    override fun translate(text: String, srcLang: String, context: List<Pair<String, String>>, cancel: CancelToken): String {
        lastTiming = null
        val ctx = JSONArray()
        for ((s, t) in context.takeLast(6)) ctx.put(JSONObject().put("src", s).put("tgt", t))
        val body = JSONObject()
            .put("text", text).put("srcLang", if (Langs.isWireCode(srcLang)) srcLang else "und").put("tgtLang", "km")
            .put("mode", "tv").put("register", register().takeIf { it in REGISTERS } ?: "everyday").put("endOfPhrase", true).put("context", ctx)
            .put("spend", spend()).put("confidential", false)
        // 3.7: only the dictionary entries used in this sentence (or the last two of context) go with it
        val terms = Glossary.relevant(glossary(), (listOf(text) + context.takeLast(2).map { it.first }).joinToString("\n"))
        if (terms.isNotEmpty()) body.put("glossary", terms)
        val call: Call = http.newCall(post("translate.php", body))
        cancel.onCancel { call.cancel() }
        call.execute().use { res ->
            ok(res)
            val parser = TranslateStreamParser()
            val src = res.body?.byteStream() ?: throw TranslateException("empty answer")
            val buf = ByteArray(4096)
            val t0 = System.nanoTime()
            var first: Long? = null
            while (true) { val n = src.read(buf); if (n < 0) break; parser.feed(buf, n); if (first == null && parser.hasText) first = (System.nanoTime() - t0) / 1_000_000 }
            val out = parser.finish()
            lastTiming = TranslateTiming(parser.provider, parser.providerMs, first)
            return out
        }
    }

    /** 10-minute Azure authorization token for the Khmer voice. Refused (402) when the free characters are used up. */
    fun azureToken(): AzureToken = azureToken(null)

    /** 4.2: [avoid] = the resource Azure just refused; the server then picks another of the owner's resources if it has one. */
    fun azureToken(avoid: String?): AzureToken {
        val body = JSONObject().put("purpose", "tts").put("mode", spend()).put("confidential", false)
        if (!avoid.isNullOrEmpty()) body.put("avoid", avoid.take(48))
        val j = json(post("token.php", body))
        val t = j.optString("token", "")
        if (t.isEmpty()) throw IOException("no token in the answer")
        return AzureToken(t, j.optString("region", ""), j.optInt("expiresIn", 600), j.optString("res", "").take(48), j.optString("resName", "").take(60))
    }

    /**
     * Counts only, never text. 4.2: [azureRes] = the resource the Azure characters were spoken with; [voiceChars] = characters
     * each voice provider synthesised; [voiceSwitches] = provider changes; [azureRefused] = (res, kind) of a refusal by Azure.
     */
    fun usage(listenSeconds: Double, azureTtsChars: Int, geminiSeconds: Double = 0.0, azureRes: String? = null,
              voiceChars: Map<String, Int> = emptyMap(), voiceSwitches: Int = 0, azureRefused: Pair<String, String>? = null) {
        val b = JSONObject().put("listenSeconds", listenSeconds).put("azureSttSeconds", 0).put("azureTtsChars", azureTtsChars).put("geminiSeconds", geminiSeconds)
        if (!azureRes.isNullOrEmpty()) b.put("azureRes", azureRes)
        if (voiceChars.values.any { it > 0 }) b.put("voiceChars", JSONObject().also { o -> voiceChars.forEach { (k, v) -> if (v > 0) o.put(k, v) } })
        if (voiceSwitches > 0) b.put("voiceSwitches", voiceSwitches)
        azureRefused?.let { (res, kind) -> b.put("azureRefused", JSONObject().put("res", res).put("kind", kind).put("use", "tts")) }
        json(post("usage.php", b))
    }

    /**
     * 4.2: one sentence of the Gemini voice through api/voice.php (the key stays on the server; free tier only, Live media
     * and preview only, never confidential: the server refuses anything else). [voice] = "female" | "male" | a preset the
     * server listed; [style] natural | calm | lively | serious | gentle; [rate] 0.8–1.3; [kind] "tv" | "preview".
     * A refusal is an [ApiException] like every other endpoint (402 free_exhausted, 429 rate_limited, 503 provider_unavailable).
     */
    fun geminiVoice(text: String, voice: String, style: String, rate: Double, kind: String, cancel: CancelToken? = null): GeminiSpeech {
        val body = JSONObject().put("text", text).put("voice", voice).put("style", style)
            .put("rate", Math.round(rate.coerceIn(0.8, 1.3) * 100) / 100.0).put("kind", kind).put("confidential", false).put("mode", spend())
        val call = http.newCall(post("voice.php", body))
        cancel?.onCancel { call.cancel() }
        call.execute().use { res ->
            ok(res)
            val type = res.header("Content-Type", "") ?: ""
            if (type.contains("json") || type.contains("html")) throw BadAnswerException("the voice answer is not audio")
            val pcm = res.body?.bytes() ?: throw BadAnswerException("empty voice answer")
            if (pcm.size < 480) throw BadAnswerException("the voice answer is too short")
            return GeminiSpeech(if (pcm.size % 2 == 0) pcm else pcm.copyOf(pcm.size - 1),
                (res.header("X-KL-Provider") ?: "").take(60), (res.header("X-KL-Voice") ?: "").take(24))
        }
    }

    /**
     * 3.5: a single-use, short-lived Gemini Live token (public media only; the server refuses anything else and
     * never selects a paid service). The permanent key stays on the server.
     */
    fun liveToken(handle: String, resumption: Boolean, match: String = ""): LiveGrant {
        // 3.6: "auto" / "original" ask for no preset voice (Google then imitates each speaker); "male" / "female" for the owner's preset
        val j = json(post("live_token.php", JSONObject().put("kind", "tv").put("confidential", false).put("mode", "free").put("handle", handle).put("resumption", resumption).put("match", match)))
        val t = j.optString("token", "")
        val urls = j.optJSONArray("wsUrls") ?: JSONArray()
        val setup = j.optJSONObject("setup")
        if (t.isEmpty() || setup == null) throw IOException("no token in the answer")
        return LiveGrant(t, (0 until urls.length()).map { urls.optString(it, "") }.filter { it.startsWith("wss://") || it.startsWith("ws://127.0.0.1") },
            setup.toString(), j.optString("model", ""), j.optString("voice", ""), j.optInt("expiresIn", 1800), j.optBoolean("resumption", false),
            j.optString("voiceMode", ""), j.optString("voiceGender", ""), j.optString("voiceNote", ""))
    }

    fun ping(): Boolean = pingMs() != null

    /**
     * 4.1.1: the round trip to the server's public ping.php in ms, or null when it did not answer "ok". Short
     * timeouts of its own: it is asked only to tell "no internet" from "the server is in trouble".
     */
    fun pingMs(): Long? = try {
        val t0 = System.nanoTime()
        val ok = pingHttp.newCall(request("ping.php", auth = false).get().build()).execute().use { res ->
            res.isSuccessful && JSONObject(res.body?.string() ?: "").optBoolean("ok", false)
        }
        if (ok) (System.nanoTime() - t0) / 1_000_000 else null
    } catch (e: Exception) { null }

    companion object {
        /** 3.7 translation styles the server knows ("everyday" = Natural) */
        val REGISTERS = setOf("everyday", "formal", "casual", "literal")
        /** 4.2: a Gemini voice preset name as the server validates it */
        val PRESET = Regex("^[A-Za-z]{2,24}$")
        private val JSON = "application/json".toMediaType()
        private val WAV = "audio/wav".toMediaType()
    }
}

/**
 * Azure authorization tokens live 10 minutes; one is reused for 8 and then replaced.
 * 4.2: when Azure refuses a synthesis, [refused] reports it ([onRefused]: res, kind), drops the token, and the next
 * [get] asks token.php with `avoid` = that resource ([fetchAvoiding]) so the server picks another of the owner's resources.
 */
class AzureTokenCache(
    private val fetch: () -> AzureToken,
    private val clock: () -> Long = System::currentTimeMillis,
    private val reuseMs: Long = 8 * 60_000,
    private val fetchAvoiding: ((String) -> AzureToken)? = null,
    private val onRefused: (res: String, kind: String) -> Unit = { _, _ -> },
) {
    private var cached: AzureToken? = null
    private var at = 0L
    private var avoid: String? = null

    @Synchronized
    fun get(): AzureToken {
        cached?.let { if (clock() - at < reuseMs) return it }
        val a = avoid
        val t = if (a != null && fetchAvoiding != null) fetchAvoiding.invoke(a) else fetch()
        avoid = null
        cached = t; at = clock()
        return t
    }

    @Synchronized fun invalidate() { cached = null }

    /** The resource of the token in use ("" = unknown / older server). */
    @Synchronized fun currentRes(): String = cached?.res ?: ""

    /** Azure refused a synthesis made with [tok]: report it, drop the token, avoid that resource at the next request. */
    fun refused(tok: AzureToken, kind: String) {
        synchronized(this) { if (cached === tok) cached = null; avoid = tok.res.ifEmpty { null } }
        if (tok.res.isNotEmpty()) try { onRefused(tok.res, kind) } catch (_: Exception) { }
    }
}
