package com.chandyhack.khmerlive.core

import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okio.Buffer
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.*
import org.junit.Before
import org.junit.Test
import java.util.Base64
import java.util.concurrent.TimeUnit

/** The HTTP contract with server-php/api, against a scripted server. */
class ApiClientTest {
    private lateinit var server: MockWebServer
    private var token: String? = "DEVICE.TOKEN"
    private var spend = "free"
    private lateinit var api: ApiClient

    @Before fun setUp() {
        server = MockWebServer(); server.start()
        api = ApiClient({ server.url("/khmerlive/").toString() }, { token }, { spend })
    }
    @After fun tearDown() { server.shutdown() }

    private fun json(s: String, code: Int = 200) = MockResponse().setResponseCode(code).setHeader("Content-Type", "application/json; charset=utf-8").setBody(s)

    @Test fun authSendsTheCodeAndNoToken() {
        server.enqueue(json("{\"token\":\"abc.def\",\"simulated\":false,\"newField\":[1,2]}"))
        val r = api.auth(" 123-456-789 ")
        assertEquals("abc.def", r.token); assertFalse(r.simulated)
        val req = server.takeRequest()
        assertEquals("POST", req.method); assertEquals("/khmerlive/api/auth.php", req.path)
        assertEquals("123-456-789", JSONObject(req.body.readUtf8()).getString("code"))
        assertNull(req.getHeader("Authorization")); assertNull(req.getHeader("X-KL-Token"))
    }

    @Test fun wrongCodeAndTooManyAttempts() {
        server.enqueue(json("{\"error\":\"unauthorized\",\"message\":\"\"}", 401))
        server.enqueue(json("{\"error\":\"too_many_attempts\",\"message\":\"\"}", 429))
        assertTrue(assertThrows(ApiException::class.java) { api.auth("x") }.unauthorized)
        val e = assertThrows(ApiException::class.java) { api.auth("x") }
        assertEquals(429, e.status); assertEquals("too_many_attempts", e.code); assertFalse(e.fatal)
    }

    @Test fun sessionAsksForFreeAndToleratesUnknownAndMissingFields() {
        server.enqueue(json("""{"v":1,"simulated":false,"mode":"free","modeCeiling":"free","confidential":false,"stt":"whisper","translate":"server",
            "tts":["azure","device","hologram"],"azure":{"region":"southeastasia","voiceFemale":"km-KH-SreymomNeural","voiceMale":"km-KH-PisethNeural","extra":1},
            "spellNumbers":true,"somethingNew":{"a":1}}"""))
        val s = api.session()
        assertEquals("whisper", s.stt); assertEquals(listOf("azure", "device", "hologram"), s.tts)
        assertEquals("southeastasia", s.azureRegion); assertEquals("km-KH-PisethNeural", s.voiceMale); assertTrue(s.spellNumbers)
        val req = server.takeRequest()
        assertEquals("GET", req.method); assertEquals("/khmerlive/api/session.php?mode=free&confidential=0&kind=tv", req.path)
        assertEquals("Bearer DEVICE.TOKEN", req.getHeader("Authorization")); assertEquals("DEVICE.TOKEN", req.getHeader("X-KL-Token"))

        server.enqueue(json("{}"))
        val bare = api.session()
        assertEquals(emptyList<String>(), bare.tts); assertEquals("km-KH-SreymomNeural", bare.voiceFemale); assertFalse(bare.simulated)
    }

    @Test fun transcribeSendsWavAndHeaders() {
        server.enqueue(json("{\"text\":\" Bonjour à tous. \",\"language\":\"french\",\"provider\":\"w\",\"remainingRequests\":1234,\"remainingSource\":\"reported\",\"rpm\":20}"))
        server.enqueue(json("{\"text\":\"\",\"language\":\"\",\"provider\":\"w\",\"remainingRequests\":null,\"remainingSource\":null,\"rpm\":0}"))
        val wav = Pcm.wav(ByteArray(32000) { 1 })
        val t = api.transcribe(wav, "fr", "les mots d'avant: Élysée ខ្មែរ")
        assertEquals("Bonjour à tous.", t.text); assertEquals("french", t.language); assertEquals(1234, t.remainingRequests); assertEquals("reported", t.remainingSource)
        val req = server.takeRequest()
        assertEquals("/khmerlive/api/transcribe.php", req.path); assertEquals("POST", req.method)
        assertEquals("audio/wav", req.getHeader("Content-Type"))
        assertEquals("free", req.getHeader("X-KL-Spend")); assertEquals("0", req.getHeader("X-KL-Confidential")); assertEquals("fr", req.getHeader("X-KL-Lang"))
        assertEquals("les mots d'avant: Élysée ខ្មែរ", String(Base64.getDecoder().decode(req.getHeader("X-KL-Prompt")), Charsets.UTF_8))
        assertEquals("DEVICE.TOKEN", req.getHeader("X-KL-Token"))
        assertArrayEquals(wav, req.body.readByteArray())

        val empty = api.transcribe(wav, "und", null) // "und" and long names are never sent as a hint
        assertEquals("", empty.text); assertNull(empty.remainingRequests); assertNull(empty.remainingSource)
        val req2 = server.takeRequest()
        assertNull(req2.getHeader("X-KL-Lang")); assertNull(req2.getHeader("X-KL-Prompt"))
    }

    @Test fun translateReadsTheStreamAndChecksTheTrailer() {
        val khmer = "សួស្តី អ្នកទាំងអស់គ្នា។"
        val bytes = khmer.toByteArray()
        // the stream is cut in the middle of a three-byte Khmer character
        val body = Buffer().write(bytes, 0, 4).write(bytes, 4, bytes.size - 4).writeByte(0x1E).writeUtf8("{\"ok\":true,\"provider\":\"second\"}")
        server.enqueue(MockResponse().setHeader("Content-Type", "text/plain; charset=utf-8").setChunkedBody(body, 4))
        val ctx = (1..8).map { "src$it" to "tgt$it" }
        assertEquals(khmer, api.translate("Bonjour à tous.", "fr", ctx, CancelToken()))
        val req = server.takeRequest()
        assertEquals("/khmerlive/api/translate.php", req.path)
        val j = JSONObject(req.body.readUtf8())
        assertEquals("Bonjour à tous.", j.getString("text")); assertEquals("fr", j.getString("srcLang")); assertEquals("km", j.getString("tgtLang"))
        assertEquals("tv", j.getString("mode")); assertEquals("free", j.getString("spend")); assertFalse(j.getBoolean("confidential"))
        assertEquals(6, j.getJSONArray("context").length()) // the last six pairs only
        assertEquals("src3", j.getJSONArray("context").getJSONObject(0).getString("src"))
        assertEquals("tgt8", j.getJSONArray("context").getJSONObject(5).getString("tgt"))
    }

    @Test fun translateSendsTheStyleAndOnlyTheDictionaryTermsUsed() {
        // 3.7: Natural ("everyday") unless the page chose another style; the dictionary is filtered per sentence
        var register = "everyday"
        val terms = "Élysée = វិមានអេលីហ្សេ\nASEAN = អាស៊ាន\nart = សិល្បៈ"
        val a = ApiClient({ server.url("/khmerlive/").toString() }, { token }, { spend }, register = { register }, glossary = { terms })
        fun ok() = server.enqueue(MockResponse().setBody(Buffer().writeUtf8("ក").writeByte(0x1E).writeUtf8("{\"ok\":true}")))
        ok(); a.translate("Au palais de l'Élysée", "fr", emptyList(), CancelToken())
        var j = JSONObject(server.takeRequest().body.readUtf8())
        assertEquals("everyday", j.getString("register")); assertEquals("Élysée = វិមានអេលីហ្សេ", j.getString("glossary"))
        register = "casual"; ok(); a.translate("They started", "en", listOf("ASEAN summit" to "កិច្ចប្រជុំអាស៊ាន"), CancelToken())
        j = JSONObject(server.takeRequest().body.readUtf8())
        assertEquals("casual", j.getString("register")); assertEquals("ASEAN = អាស៊ាន", j.getString("glossary")) // from the context, not "art" in "started"
        register = "bogus"; ok(); a.translate("nothing here", "en", emptyList(), CancelToken())
        j = JSONObject(server.takeRequest().body.readUtf8())
        assertEquals("everyday", j.getString("register")); assertFalse(j.has("glossary"))
    }

    @Test fun translateFailures() {
        server.enqueue(MockResponse().setBody("សួស្តី")) // cut off: no trailer
        server.enqueue(MockResponse().setBody(Buffer().writeByte(0x1E).writeUtf8("{\"error\":\"translate_failed\",\"message\":\"x: HTTP 500\"}")))
        server.enqueue(json("{\"error\":\"free_exhausted\",\"message\":\"The free allowance is used up\",\"resetAt\":1800000000}", 402))
        assertThrows(TranslateException::class.java) { api.translate("a", "fr", emptyList(), CancelToken()) }
        assertEquals("translate_failed", assertThrows(TranslateException::class.java) { api.translate("a", "fr", emptyList(), CancelToken()) }.message)
        val e = assertThrows(ApiException::class.java) { api.translate("a", "xx-unknown", emptyList(), CancelToken()) }
        assertEquals(402, e.status); assertEquals("free_exhausted", e.code); assertEquals(1_800_000_000L, e.resetAt); assertTrue(e.fatal)
        server.takeRequest(); server.takeRequest()
        assertEquals("und", JSONObject(server.takeRequest().body.readUtf8()).getString("srcLang"))
    }

    @Test fun cancelAbortsARunningTranslation() {
        server.enqueue(MockResponse().setBody("x").setBodyDelay(5, TimeUnit.SECONDS))
        val cancel = CancelToken()
        val t0 = System.currentTimeMillis()
        Thread { Thread.sleep(150); cancel.cancel() }.start()
        assertThrows(java.io.IOException::class.java) { api.translate("a", "fr", emptyList(), cancel) }
        assertTrue(System.currentTimeMillis() - t0 < 3000)
        assertTrue(cancel.cancelled)
    }

    @Test fun azureTokenForTheVoiceOnlyAndUsageReport() {
        server.enqueue(json("{\"token\":\"AZ-SHORT\",\"region\":\"southeastasia\",\"expiresIn\":600}"))
        server.enqueue(json("{\"ok\":true}"))
        val t = api.azureToken()
        assertEquals("AZ-SHORT", t.token); assertEquals("southeastasia", t.region); assertEquals(600, t.expiresInSeconds)
        val j = JSONObject(server.takeRequest().body.readUtf8())
        assertEquals("tts", j.getString("purpose")); assertEquals("free", j.getString("mode")); assertFalse(j.getBoolean("confidential"))
        api.usage(19.5, 240)
        val req = server.takeRequest()
        assertEquals("/khmerlive/api/usage.php", req.path)
        val u = JSONObject(req.body.readUtf8())
        assertEquals(19.5, u.getDouble("listenSeconds"), 1e-9); assertEquals(0, u.getInt("azureSttSeconds")); assertEquals(240, u.getInt("azureTtsChars"))
    }

    @Test fun spendingModeIsFreeUnlessTheUserChoseOtherwiseAndIsSentEverywhere() {
        // default constructor argument: free
        val plain = ApiClient({ server.url("/").toString() }, { "t" })
        server.enqueue(json("{}")); plain.session()
        assertTrue(server.takeRequest().path!!.contains("mode=free"))

        spend = "automatic" // only ever a deliberate choice in the advanced settings; the server still caps it
        server.enqueue(json("{}")); server.enqueue(json("{\"text\":\"\"}")); server.enqueue(MockResponse().setBody(Buffer().writeByte(0x1E).writeUtf8("{\"ok\":true}")))
        server.enqueue(json("{\"token\":\"x\"}"))
        api.session(); api.transcribe(Pcm.wav(ByteArray(3200)), null, null)
        try { api.translate("a", "fr", emptyList(), CancelToken()) } catch (_: TranslateException) { }
        api.azureToken()
        assertTrue(server.takeRequest().path!!.contains("mode=automatic"))
        assertEquals("automatic", server.takeRequest().getHeader("X-KL-Spend"))
        assertEquals("automatic", JSONObject(server.takeRequest().body.readUtf8()).getString("spend"))
        assertEquals("automatic", JSONObject(server.takeRequest().body.readUtf8()).getString("mode"))
    }

    @Test fun noTokenMeansUnauthorizedWithoutARequest() {
        token = null
        assertTrue(assertThrows(ApiException::class.java) { api.session() }.unauthorized)
        assertEquals(0, server.requestCount)
    }

    @Test fun plainHttpIsRefusedExceptOnThisMachine() {
        val remote = ApiClient({ "http://example.com/khmerlive" }, { "t" })
        assertEquals("https_required", assertThrows(ApiException::class.java) { remote.session() }.code)
        assertEquals("https://chandyhack.com/khmerlive/api/ping.php", ApiClient({ "https://chandyhack.com/khmerlive/" }, { null }).url("ping.php"))
    }

    @Test fun errorBodiesThatAreNotJson() {
        server.enqueue(MockResponse().setResponseCode(500).setBody("<html>Internal Server Error</html>"))
        server.enqueue(MockResponse().setBody("<html>captive portal</html>"))
        val e = assertThrows(ApiException::class.java) { api.session() }
        assertEquals("http_500", e.code); assertFalse(e.fatal)
        assertThrows(java.io.IOException::class.java) { api.session() }
        server.enqueue(json("{\"ok\":true,\"t\":1}")); assertTrue(api.ping())
        server.enqueue(MockResponse().setResponseCode(503)); assertFalse(api.ping())
    }
}
