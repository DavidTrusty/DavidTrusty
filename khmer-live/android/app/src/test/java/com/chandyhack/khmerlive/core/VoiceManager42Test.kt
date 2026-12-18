package com.chandyhack.khmerlive.core

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okio.Buffer
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.io.File
import java.io.IOException

/**
 * 4.2 Smart Voice Manager: every case of docs/voice-router-vectors.json (shared with the website's TypeScript router),
 * run through the real VoiceRouter.prepare loop with scripted providers.
 */
class VoiceRouterVectorsTest {
    private class Fail(val why: NetCause, val until: Long?) : Exception("scripted ${why.wire}")

    private fun vectors(): JSONObject {
        val f = listOf("../docs/voice-router-vectors.json", "../../docs/voice-router-vectors.json").map { File(it) }.firstOrNull { it.isFile }
            ?: throw AssertionError("docs/voice-router-vectors.json not found from ${File(".").absolutePath}")
        return JSONObject(f.readText())
    }

    @Test fun defaultsMatchTheContract() {
        val d = vectors().getJSONObject("defaults")
        assertEquals(d.getLong("restMs"), VoiceRouter.REST_MS)
        assertEquals(d.getLong("minLimitMs"), VoiceRouter.MIN_LIMIT_MS)
        assertEquals(d.getLong("maxWaitMs"), VoiceRouter.MAX_WAIT_MS)
    }

    @Test fun everySharedVectorPasses() {
        val cases = vectors().getJSONArray("cases")
        assertTrue(cases.length() >= 8)
        for (c in 0 until cases.length()) runCase(cases.getJSONObject(c))
    }

    private fun strings(a: JSONArray) = (0 until a.length()).map { a.getString(it) }

    private fun runCase(case: JSONObject) {
        val name = case.getString("name")
        val order = strings(case.getJSONArray("order"))
        val allowed = case.optJSONArray("allowed")?.let { strings(it) } ?: order
        var now = 0L
        var script = JSONObject()
        val calls = HashMap<String, Int>()
        val engines = VoiceRouter.PROVIDERS.map { id ->
            object : VoiceEngine {
                override val name = id
                override fun prepare(text: String, rate: Double): Any {
                    calls[id] = (calls[id] ?: 0) + 1
                    if (!script.has(id)) throw AssertionError("$name @ $now: $id was tried but the case gives it no outcome")
                    val o = script.get(id)
                    if (o == "ok") return "$id:$text"
                    val j = o as JSONObject
                    val cause = NetCause.values().first { it.wire == j.getString("cause") }
                    throw Fail(cause, if (j.has("untilMs")) j.getLong("untilMs") else null)
                }
                override fun play(prepared: Any, cancel: CancelToken) {}
            }
        }
        val router = VoiceRouter(engines, { order }, allowed, { now },
            classify = { (it as Fail).why }, askedUntil = { e, _ -> (e as Fail).until }, cache = null)
        val steps = case.getJSONArray("steps")
        for (s in 0 until steps.length()) {
            val step = steps.getJSONObject(s)
            now = step.getLong("at"); script = step.getJSONObject("speak"); calls.clear()
            val p = router.prepare("sentence $s", 1.0)
            val expect = step.getJSONObject("expect")
            val where = "$name, step $s (at $now)"
            assertEquals(where, if (expect.isNull("spoke")) null else expect.getString("spoke"), p?.engine?.name)
            assertTrue("$where: a provider was tried twice: $calls", calls.values.all { it == 1 })
            if (expect.has("switched")) assertEquals("$where switched", expect.getBoolean("switched"), router.lastOutcome!!.switched)
            expect.optJSONObject("states")?.let { st ->
                for (id in st.keys()) assertEquals("$where state of $id", st.getString(id), router.state(id, now).wire)
            }
        }
    }
}

class VoiceRouterTest {
    private class Eng(override val name: String, var error: Exception? = null, val cached: Boolean = true) : VoiceEngine {
        val asked = ArrayList<String>()
        val styles = ArrayList<String?>()
        override fun prepare(text: String, rate: Double): Any = prepare(text, rate, null)
        override fun prepare(text: String, rate: Double, style: VoiceStyle?): Any {
            asked.add(text); styles.add(style?.gender); error?.let { throw it }
            return ByteArray(1000 + text.length)
        }
        override fun play(prepared: Any, cancel: CancelToken) {}
        override fun cacheKey(text: String, rate: Double, style: VoiceStyle?) = if (cached) VoiceCache.key(name, style?.gender ?: "f", rate, "", text) else null
        override fun reusable(prepared: Any) = prepared is ByteArray
        override fun sizeBytes(prepared: Any) = (prepared as ByteArray).size
    }

    @Test fun deviceStaysLastUnlessFirstAndServerListIsRespected() {
        assertEquals(listOf("azure", "gemini", "device"), VoiceRouter.effectiveOrder(listOf("azure", "device", "gemini"), VoiceRouter.PROVIDERS))
        assertEquals(listOf("device", "gemini", "azure"), VoiceRouter.effectiveOrder(listOf("device", "gemini", "azure"), VoiceRouter.PROVIDERS))
        assertEquals(listOf("gemini", "azure", "device"), VoiceRouter.effectiveOrder(listOf("gemini"), VoiceRouter.PROVIDERS)) // reorder, never remove
        assertEquals(listOf("azure", "device"), VoiceRouter.effectiveOrder(listOf("gemini", "azure", "device"), listOf("device", "azure")).let { it.filter { x -> x != "gemini" } })
        assertEquals(listOf("azure", "gemini", "device"), VoiceRouter.effectiveOrder(listOf("local", "nonsense"), VoiceRouter.PROVIDERS))
        assertEquals(listOf("azure", "gemini", "device"), VoiceRouter.parseOrder("x,,"))
        assertEquals(listOf("gemini", "azure"), VoiceRouter.parseOrder("gemini,azure,gemini"))
    }

    @Test fun theSentenceGenderGoesToWhicheverProviderSpeaks() {
        val azure = Eng("azure", ApiException(402, "free_exhausted", 9_999_999_999)); val gemini = Eng("gemini")
        val r = VoiceRouter(listOf(azure, gemini), { VoiceRouter.DEFAULT_ORDER }, listOf("azure", "gemini"))
        val male = VoiceStyle.fixed("male")
        assertEquals("gemini", r.prepare("ជំរាបសួរ", 1.0, male)!!.engine.name)
        assertEquals(listOf<String?>("male"), azure.styles); assertEquals(listOf<String?>("male"), gemini.styles)
    }

    @Test fun cacheServesReplaysAndRepeatsWithoutANewRequest() {
        val g = Eng("gemini")
        val spoken = ArrayList<String>()
        val r = VoiceRouter(listOf(g), { listOf("gemini") }, listOf("gemini"), listener = object : VoiceRouter.Listener {
            override fun onSpoke(id: String, chars: Int, synthesised: Boolean) { spoken.add("$id $chars $synthesised") }
        })
        val female = VoiceStyle.fixed("female")
        val a = r.prepare("សួស្តី", 1.0, female)!!
        val b = r.prepare("សួស្តី", 1.0, female)!! // the same sentence again, straight after: no second request
        assertSame(a.data, b.data)
        assertEquals(1, g.asked.size)
        // a replay at another speed (the queue sped up) and with no style: the kept audio, in the voice it was first made with
        val c = r.prepareReplay("សួស្តី", 1.15, null)!!
        assertSame(a.data, c.data); assertEquals(1, g.asked.size)
        assertEquals(listOf("gemini 6 true", "gemini 6 false", "gemini 6 false"), spoken)
        // a different voice for the same text is a different key
        r.prepare("សួស្តី", 1.0, VoiceStyle.fixed("male"))
        assertEquals(2, g.asked.size)
        r.close()
        assertEquals(0, r.cacheStats()!!.entries)
        assertNull("closed: nothing more is spoken", r.prepare("ថ្មី", 1.0))
    }

    @Test fun cacheIsBoundedBySentencesAndBytes() {
        val c = VoiceCache(maxEntries = 40, maxBytes = 8L * 1024 * 1024)
        repeat(45) { c.put("k$it", "azure", "t$it", ByteArray(10)) { d -> (d as ByteArray).size } }
        assertEquals(40, c.size()); assertNull(c.get("k0")); assertNotNull(c.get("k44"))
        // least recently USED goes first
        assertNotNull(c.get("k5"))
        c.put("new", "azure", "n", ByteArray(10)) { d -> (d as ByteArray).size }
        assertNotNull(c.get("k5")); assertNull(c.get("k6"))
        val big = VoiceCache(maxEntries = 40, maxBytes = 3_000_000)
        repeat(5) { big.put("b$it", "gemini", "x$it", ByteArray(1_000_000)) { d -> (d as ByteArray).size } }
        assertEquals(3, big.size()); assertTrue(big.bytes() <= 3_000_000)
        big.clear(); assertEquals(0, big.size())
    }

    @Test fun noVoiceForMusicSignsOrBracketedNoise() {
        for (t in listOf("", " ", "♪", "♪ ♪ ♫", "[music]", "(applause)", "[តន្ត្រី]", "...!?", "♪ [Music] ♪", "123")) assertFalse(t, VoiceText.hasSpeech(t))
        for (t in listOf("សួស្តី", "♪ សួស្តី ♪", "Hello", "(applause) ជំរាបសួរ")) assertTrue(t, VoiceText.hasSpeech(t))
        val g = Eng("gemini")
        val r = VoiceRouter(listOf(g), { listOf("gemini") }, listOf("gemini"))
        assertNull(r.prepare("♪ [music] ♪", 1.0))
        assertTrue("no request was made", g.asked.isEmpty())
        assertEquals(VoiceRouter.State.READY, r.state("gemini"))
    }

    @Test fun switchesAreCountedAndCarryTheReasonClass() {
        var t = 0L
        val azure = Eng("azure"); val gemini = Eng("gemini"); val device = Eng("device", cached = false)
        val seen = ArrayList<String>()
        val r = VoiceRouter(listOf(azure, gemini, device), { VoiceRouter.DEFAULT_ORDER }, VoiceRouter.PROVIDERS, { t }, listener = object : VoiceRouter.Listener {
            override fun onSwitch(from: String, to: String, why: VoiceRouter.SwitchReason) { seen.add("$from>$to ${why.wire}") }
        })
        r.prepare("ក", 1.0)
        azure.error = ApiException(429, "rate_limited", 0, "", 5000); r.prepare("ខ", 1.0)
        t = 5000; azure.error = null; r.prepare("គ", 1.0)
        azure.error = ApiException(503, "provider_unavailable", 0, "", 0, "config"); gemini.error = IOException("down"); r.prepare("ឃ", 1.0)
        assertEquals(listOf("azure>gemini limit", "gemini>azure back", "azure>device not_set_up"), seen)
        assertEquals(3, r.switches)
        assertEquals(VoiceRouter.State.OFF, r.state("azure")); assertEquals(VoiceRouter.State.RESTING, r.state("gemini"))
        assertEquals(listOf("azure off", "gemini resting", "device ready"), r.statuses().map { "${it.id} ${it.state.wire}" })
    }

    @Test fun azureRefusalOfOneSynthesisRestsWithoutAskingTheNetwork() {
        var asked = 0
        val azure = Eng("azure", AzureRefusal(AzureRefusal.QUOTA, "Forbidden")); val device = Eng("device", cached = false)
        val r = VoiceRouter(listOf(azure, device), { VoiceRouter.DEFAULT_ORDER }, listOf("azure", "device"), classify = { asked++; NetCause.OFFLINE })
        assertEquals("device", r.prepare("ក", 1.0)!!.engine.name)
        assertEquals(0, asked)
        assertEquals(VoiceRouter.State.RESTING, r.state("azure")) // only token.php's own refusal makes it exhausted / limited
    }
}

/** Azure with several resources: a refused synthesis is reported, the token dropped, and another resource asked for. */
class AzureResources42Test {
    private lateinit var server: MockWebServer
    private lateinit var api: ApiClient

    @Before fun setUp() { server = MockWebServer(); server.start(); api = ApiClient({ server.url("/kl/").toString() }, { "DEV.TOKEN" }) }
    @After fun tearDown() { server.shutdown() }
    private fun json(s: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(s)

    @Test fun cancellationCodesAreClassified() {
        assertEquals("quota", AzureRefusal.kindOf("TooManyRequests", "Quota exceeded for this month"))
        assertEquals("rate", AzureRefusal.kindOf("TooManyRequests", "Too many requests"))
        assertEquals("quota", AzureRefusal.kindOf("Forbidden", "quota exceeded"))
        assertEquals("auth", AzureRefusal.kindOf("Forbidden", "forbidden"))
        assertEquals("auth", AzureRefusal.kindOf("AuthenticationFailure", ""))
        for (c in listOf("ConnectionFailure", "ServiceTimeout", "ServiceError", "ServiceUnavailable")) assertEquals("error", AzureRefusal.kindOf(c, ""))
        assertNull(AzureRefusal.kindOf("BadRequest", "bad SSML")); assertNull(AzureRefusal.kindOf("RuntimeError", ""))
    }

    @Test fun refusedResourceIsReportedAvoidedAndTheSameSentenceTriedOnce() {
        server.enqueue(json("""{"token":"T1","region":"southeastasia","expiresIn":600,"res":"r1","resName":"primary","plan":"F0"}"""))
        server.enqueue(json("""{"token":"T2","region":"eastasia","expiresIn":600,"res":"r2","resName":"backup","plan":"F0"}"""))
        val reported = ArrayList<String>()
        val tokens = AzureTokenCache({ api.azureToken() }, fetchAvoiding = { res -> api.azureToken(res) }, onRefused = { res, kind -> reported.add("$res $kind") })
        val tried = ArrayList<String>()
        val out = AzureRefusal.withRetry(tokens) { tok ->
            tried.add("${tok.res}@${tok.region}")
            if (tok.res == "r1") throw AzureRefusal(AzureRefusal.QUOTA, "Forbidden")
            "audio from ${tok.resName}"
        }
        assertEquals("audio from backup", out)
        assertEquals(listOf("r1@southeastasia", "r2@eastasia"), tried)
        assertEquals(listOf("r1 quota"), reported)
        assertFalse(JSONObject(server.takeRequest().body.readUtf8()).has("avoid"))
        val second = JSONObject(server.takeRequest().body.readUtf8())
        assertEquals("r1", second.getString("avoid")); assertEquals("tts", second.getString("purpose")); assertEquals("free", second.getString("mode"))
        assertEquals("r2", tokens.currentRes())
    }

    @Test fun onlyOneRetryAndTokenRefusalsGoToTheRouter() {
        server.enqueue(json("""{"token":"T1","region":"x","res":"r1"}"""))
        server.enqueue(json("""{"token":"T2","region":"x","res":"r2"}"""))
        val reported = ArrayList<String>()
        val tokens = AzureTokenCache({ api.azureToken() }, fetchAvoiding = { res -> api.azureToken(res) }, onRefused = { res, kind -> reported.add("$res $kind") })
        var n = 0
        assertThrows(AzureRefusal::class.java) { AzureRefusal.withRetry<String>(tokens) { n++; throw AzureRefusal(AzureRefusal.RATE, "TooManyRequests") } }
        assertEquals(2, n); assertEquals(listOf("r1 rate", "r2 rate"), reported)
        // every resource used up: token.php itself refuses → exhausted in the router (not a loop)
        server.enqueue(json("""{"error":"free_exhausted","resetAt":4102444800}""", 402))
        val e = assertThrows(ApiException::class.java) { AzureRefusal.withRetry(tokens) { "never" } }
        assertEquals(NetCause.QUOTA, e.netCause)
        assertEquals(VoiceRouter.State.EXHAUSTED, VoiceRouter.next(e.netCause, VoiceRouter.serverUntil(e, 0), 0).first)
        assertEquals("r2", JSONObject(server.let { it.takeRequest(); it.takeRequest(); it.takeRequest() }.body.readUtf8()).getString("avoid"))
    }

    @Test fun usageCarriesResourceProviderCharsSwitchesAndRefusals() {
        val m = UsageMeter()
        m.addListen(30.0); m.addAzureChars(120, "r1"); m.addAzureChars(30, "r2"); m.addVoiceChars("azure", 150); m.addVoiceChars("gemini", 40); m.addSwitch()
        repeat(2) { server.enqueue(json("""{"ok":true}""")) }
        assertTrue(m.flush { r -> api.usage(r.listenSeconds, r.azureChars, 0.0, r.azureRes, r.voiceChars, r.switches) })
        val a = JSONObject(server.takeRequest().body.readUtf8()); val b = JSONObject(server.takeRequest().body.readUtf8())
        assertEquals("r1", a.getString("azureRes")); assertEquals(120, a.getInt("azureTtsChars")); assertEquals(30.0, a.getDouble("listenSeconds"), 0.0)
        assertEquals(150, a.getJSONObject("voiceChars").getInt("azure")); assertEquals(40, a.getJSONObject("voiceChars").getInt("gemini")); assertEquals(1, a.getInt("voiceSwitches"))
        assertEquals("r2", b.getString("azureRes")); assertEquals(30, b.getInt("azureTtsChars")); assertFalse(b.has("voiceChars")); assertFalse(b.has("voiceSwitches"))
        server.enqueue(json("""{"ok":true}"""))
        api.usage(0.0, 0, azureRefused = "r1" to "quota")
        val c = JSONObject(server.takeRequest().body.readUtf8()).getJSONObject("azureRefused")
        assertEquals("r1", c.getString("res")); assertEquals("quota", c.getString("kind"))
        // a failed report keeps everything for the next one, the per-resource split included
        m.addAzureChars(10, "r1"); m.addAzureChars(5, "r2"); m.addVoiceChars("device", 7)
        server.enqueue(json("""{"ok":true}""")); server.enqueue(json("""{"error":"x"}""", 500))
        assertTrue(m.flush { r -> api.usage(r.listenSeconds, r.azureChars, 0.0, r.azureRes, r.voiceChars, r.switches) })
        var left: UsageMeter.Report? = null
        m.flush { r -> left = r }
        assertEquals("r2", left!!.azureRes); assertEquals(5, left!!.azureChars)
    }
}

/** The Gemini voice against a scripted api/voice.php. */
class GeminiVoice42Test {
    private lateinit var server: MockWebServer
    private lateinit var api: ApiClient
    private val played = ArrayList<String>()

    @Before fun setUp() { server = MockWebServer(); server.start(); api = ApiClient({ server.url("/kl/").toString() }, { "DEV.TOKEN" }) }
    @After fun tearDown() { server.shutdown() }
    private fun json(s: String, code: Int, retry: String? = null) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json").setBody(s)
        .apply { if (retry != null) setHeader("Retry-After", retry) }
    private fun pcm(bytes: Int = 4800) = MockResponse().setResponseCode(200).setHeader("Content-Type", "audio/L16; rate=24000; channels=1")
        .setHeader("X-KL-Provider", "tts-model-a").setHeader("X-KL-Voice", "Kore").setBody(Buffer().write(ByteArray(bytes) { (it % 7).toByte() }))

    private fun engine(male: String = "", female: String = "", offered: List<String> = listOf("Kore", "Puck")) = GeminiVoiceEngine(
        speak = { t, v, s, r -> api.geminiVoice(t, v, s, r, "tv") }, preset = { g -> if (g == "male") male else female }, offered = offered,
        defaultGender = { "female" }, play = { a, _ -> played.add("${a.voice} ${a.pcm.size}") })

    @Test fun asksForTheSentenceGenderStyleAndClampedRateAndPlaysThroughTheAppPlayer() {
        server.enqueue(pcm())
        val e = engine(male = "Puck")
        val style = VoiceStyle("male", 0, 1, true, false, 0.8, "pitch", expr = "raised")
        val audio = e.prepare("ជំរាបសួរ", 1.6, style) as GeminiVoiceEngine.GeminiAudio
        assertEquals("Kore", audio.voice); assertEquals("tts-model-a", audio.provider); assertEquals(4800, audio.pcm.size)
        assertEquals(100L, e.durationMs(audio))
        e.play(audio, CancelToken()); assertEquals(listOf("Kore 4800"), played)
        val req = server.takeRequest()
        assertEquals("/kl/api/voice.php", req.path); assertEquals("Bearer DEV.TOKEN", req.getHeader("Authorization"))
        val b = JSONObject(req.body.readUtf8())
        assertEquals("ជំរាបសួរ", b.getString("text")); assertEquals("Puck", b.getString("voice")); assertEquals("lively", b.getString("style"))
        assertEquals(1.3, b.getDouble("rate"), 1e-9); assertEquals("tv", b.getString("kind")); assertFalse(b.getBoolean("confidential"))
    }

    @Test fun withoutAPresetTheGenderWordIsSentAndUnknownPresetsAreNotUsed() {
        val e = engine(male = "", female = "Nonexistent")
        assertEquals("male", e.voiceFor(VoiceStyle.fixed("male")))
        assertEquals("female", e.voiceFor(VoiceStyle.fixed("female"))) // not offered by the server
        assertEquals("female", e.voiceFor(null))
        assertEquals("gentle", GeminiVoiceEngine.styleOf(VoiceStyle("female", 0, 0, true, false, null, "", expr = "soft")))
        assertEquals("natural", GeminiVoiceEngine.styleOf(null))
        assertEquals("Puck", engine(female = "Puck", offered = emptyList()).voiceFor(VoiceStyle.fixed("female")))
    }

    @Test fun refusalsBecomeRouterStates() {
        var now = 1_000_000L
        val e = engine(); val device = object : VoiceEngine {
            override val name = "device"
            override fun prepare(text: String, rate: Double): Any = "device"
            override fun play(prepared: Any, cancel: CancelToken) {}
        }
        val r = VoiceRouter(listOf(e, device), { listOf("gemini", "device") }, listOf("gemini", "device"), { now })
        server.enqueue(json("""{"error":"rate_limited","message":""}""", 429, "7"))
        assertEquals("device", r.prepare("ក", 1.0)!!.engine.name)
        assertEquals(VoiceRouter.State.LIMITED, r.state("gemini")); assertEquals(now + 7000, r.untilMs("gemini"))
        now += 7000
        server.enqueue(json("""{"error":"provider_unavailable","cause":"provider_error","retryAfter":5,"resetAt":${now / 1000 + 5}}""", 502, "5"))
        assertEquals("device", r.prepare("ខ", 1.0)!!.engine.name)
        // an outage rests at least a minute even when the server asked for 5 s (rule 24, vectors case 9)
        assertEquals(VoiceRouter.State.RESTING, r.state("gemini")); assertEquals(now + 60_000, r.untilMs("gemini"))
        now += 60_000
        server.enqueue(json("""{"error":"free_exhausted","resetAt":${now / 1000 + 86_400}}""", 402))
        assertEquals("device", r.prepare("គ", 1.0)!!.engine.name)
        assertEquals(VoiceRouter.State.EXHAUSTED, r.state("gemini")); assertEquals((now / 1000 + 86_400) * 1000, r.untilMs("gemini"))
        now += 86_400_000
        server.enqueue(json("""{"error":"provider_unavailable","cause":"config","reason":"off"}""", 503))
        assertEquals("device", r.prepare("ឃ", 1.0)!!.engine.name)
        assertEquals(VoiceRouter.State.OFF, r.state("gemini"))
        server.enqueue(json("""{"error":"not_approved"}""", 403))
        assertEquals(VoiceRouter.State.OFF, VoiceRouter.next(NetCause.classifyApi(ApiException.from(403, """{"error":"not_approved"}""")), null, 0).first)
    }

    @Test fun aJsonOrEmptyAnswerIsNotPlayedAsAudio() {
        server.enqueue(MockResponse().setResponseCode(200).setHeader("Content-Type", "application/json").setBody("{\"ok\":true}"))
        assertThrows(BadAnswerException::class.java) { api.geminiVoice("ក", "female", "natural", 1.0, "tv") }
        server.enqueue(pcm(100))
        assertThrows(BadAnswerException::class.java) { api.geminiVoice("ក", "female", "natural", 1.0, "tv") }
    }

    @Test fun sessionReadsTheGeminiVoiceBlock() {
        server.enqueue(json("""{"tts":["azure","gemini","device"],"geminiVoice":{"available":true,"reason":"ok","voices":["Kore","Puck","bad name!"],
            "voiceFemale":"Kore","voiceMale":"Puck","genderSet":true}}""", 200))
        val s = api.session()
        assertEquals(listOf("azure", "gemini", "device"), s.tts)
        assertTrue(s.geminiVoiceAvailable); assertEquals(listOf("Kore", "Puck"), s.geminiVoices); assertEquals("Puck", s.geminiVoiceMale)
        server.enqueue(json("{}", 200))
        val old = api.session()
        assertFalse(old.geminiVoiceAvailable); assertTrue(old.geminiVoices.isEmpty())
    }
}

/** 4.2: a replay from the transcript reaches the router as a replay (so it may play the kept audio). */
class SpeechQueueReplay42Test {
    @Test fun replaysAskForReplayAndNewSentencesDoNot() {
        val calls = java.util.Collections.synchronizedList(ArrayList<String>())
        val voice = object : Voice {
            override fun prepare(text: String, rate: Double): Voice.Prepared? { calls.add("new $text"); return null }
            override fun prepareReplay(text: String, rate: Double, style: VoiceStyle?): Voice.Prepared? { calls.add("replay $text"); return null }
            override fun play(p: Voice.Prepared, cancel: CancelToken) {}
        }
        val q = SpeechQueue(voice, BacklogPolicy(), { 1.0 }, { false }, onSkip = { _, _ -> }, onSpeaking = {})
        try {
            q.enqueue(1, "ក")
            val end = System.currentTimeMillis() + 3000
            while (calls.size < 1 && System.currentTimeMillis() < end) Thread.sleep(10)
            q.enqueueNext(Pipeline.REPLAY_ID, "ខ")
            while (calls.size < 2 && System.currentTimeMillis() < end) Thread.sleep(10)
            assertEquals(listOf("new ក", "replay ខ"), calls.toList())
        } finally { q.close() }
    }
}
