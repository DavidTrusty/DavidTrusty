package com.chandyhack.khmerlive.core

import okhttp3.mockwebserver.Dispatcher
import okhttp3.mockwebserver.MockResponse
import okhttp3.mockwebserver.MockWebServer
import okhttp3.mockwebserver.RecordedRequest
import org.junit.After
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import java.io.File
import java.net.ServerSocket
import java.nio.file.Files
import java.util.Collections

/**
 * The Android client against the REAL PHP backend (khmer-live/server-php, run with `php -S`) and
 * FAKE upstream providers — the same arrangement as server-node/test/php-backend.test.ts.
 * Nothing here talks to a real provider. Skipped when no `php` binary is installed.
 */
class PhpBackendIntegrationTest {
    private val phpDir = File(System.getProperty("khmerlive.phpDir") ?: "../../server-php")
    private lateinit var upstream: MockWebServer
    private val seen = Collections.synchronizedList(ArrayList<String>())
    private var php: Process? = null
    private var base = ""
    private lateinit var dir: File
    private var token: String? = null
    private lateinit var api: ApiClient

    private fun hasPhp(): Boolean = try { ProcessBuilder("php", "-v").redirectErrorStream(true).start().let { it.inputStream.readBytes(); it.waitFor() == 0 } } catch (e: Exception) { false }

    @Before fun setUp() {
        assumeTrue("php is not installed", hasPhp())
        assumeTrue("server-php not found at $phpDir", File(phpDir, "api/session.php").isFile)
        upstream = MockWebServer()
        upstream.dispatcher = object : Dispatcher() {
            override fun dispatch(request: RecordedRequest): MockResponse {
                val path = request.path ?: ""
                seen.add(path)
                return when {
                    path == "/issueToken" -> MockResponse().setBody("AZURE-SHORT-LIVED-TOKEN")
                    path.endsWith("/chat/completions") -> MockResponse().setHeader("Content-Type", "text/event-stream").setBody(
                        listOf("សួស្តី", " អ្នក", "ទាំងអស់គ្នា។").joinToString("") { "data: {\"choices\":[{\"delta\":{\"content\":\"$it\"}}]}\n\n" } + "data: [DONE]\n\n")
                    path == "/v1/audio/transcriptions" -> MockResponse().setHeader("Content-Type", "application/json").setBody(
                        "{\"text\":\" Bonjour à tous. \",\"language\":\"french\",\"segments\":[{\"text\":\" Bonjour à tous.\",\"no_speech_prob\":0.01,\"avg_logprob\":-0.2,\"compression_ratio\":1.1}]}")
                    else -> MockResponse().setResponseCode(404)
                }
            }
        }
        upstream.start()
        dir = Files.createTempDirectory("klandroid-").toFile()
    }

    @After fun tearDown() {
        php?.destroy()
        if (::upstream.isInitialized) upstream.shutdown()
        if (::dir.isInitialized) dir.deleteRecursively()
    }

    private fun start(llmLimit: Int = 1000, extra: String = "") {
        val up = "http://127.0.0.1:${upstream.port}"
        val config = File(dir, "config.php")
        config.writeText("""<?php return [
            'access_codes' => ['123-456-789' => 'Papa'],
            'azure' => ['key' => 'AZURE-SECRET-KEY', 'region' => 'southeastasia', 'plan' => 'F0', 'voice' => true, 'token_url' => '$up/issueToken', 'free_tts_chars_per_month' => 1000],
            'llm' => [
                ['name' => 'free-one', 'tier' => 'free', 'base_url' => '$up/v1', 'api_key' => 'LLM-SECRET-KEY', 'model' => 'm1', 'limits' => ['rpd' => $llmLimit]],
                ['name' => 'paid-one', 'tier' => 'paid', 'base_url' => '$up/paid/v1', 'api_key' => 'PAID-KEY', 'model' => 'm3', 'price_in' => 1000, 'price_out' => 1000],
            ],
            'whisper' => [['name' => 'w-free', 'tier' => 'free', 'base_url' => '$up/v1', 'api_key' => 'W-KEY', 'model' => 'whisper-x', 'limits' => ['rpd' => 2000]]],
            $extra
        ];""")
        val port = ServerSocket(0).use { it.localPort }
        val pb = ProcessBuilder("php", "-S", "127.0.0.1:$port", "-t", phpDir.path).redirectErrorStream(true).redirectOutput(File(dir, "php.log"))
        pb.environment()["KHMERLIVE_CONFIG"] = config.path
        pb.environment()["KHMERLIVE_DATA"] = File(dir, "data").path
        pb.environment()["PHP_CLI_SERVER_WORKERS"] = "4"
        php = pb.start()
        base = "http://127.0.0.1:$port"
        api = ApiClient({ base }, { token })
        repeat(100) { if (api.ping()) return; Thread.sleep(50) }
        fail("php did not start: " + File(dir, "php.log").readText())
    }

    private fun speechWav() = Pcm.wav(Signals.join(Signals.tones(10, mapOf(300.0 to 0.2))))

    @Test fun fullRoundTripThroughTheRealBackend() {
        start()
        assertThrows(ApiException::class.java) { api.auth("wrong-code") }
        val auth = api.auth("123-456-789")
        assertFalse(auth.simulated)
        token = auth.token

        val s = api.session()
        assertEquals("free", s.mode); assertEquals("whisper", s.stt); assertEquals("server", s.translate)
        assertEquals(listOf("azure", "device"), s.tts)
        assertEquals("km-KH-SreymomNeural", s.voiceFemale); assertEquals("southeastasia", s.azureRegion)

        val t = api.transcribe(speechWav(), "fr", "les mots d'avant")
        assertEquals("Bonjour à tous.", t.text); assertEquals("fr", Langs.norm(t.language))
        assertEquals(1999, t.remainingRequests); assertEquals("estimated", t.remainingSource)

        assertEquals("សួស្តី អ្នកទាំងអស់គ្នា។", api.translate(t.text, "fr", listOf("Bonsoir." to "រាត្រីសួស្តី។"), CancelToken()))

        val az = api.azureToken()
        assertEquals("AZURE-SHORT-LIVED-TOKEN", az.token); assertEquals("southeastasia", az.region)
        api.usage(20.0, 100)

        assertEquals(listOf("/v1/audio/transcriptions", "/v1/chat/completions", "/issueToken"), seen.toList())
        // no provider key ever reaches the phone
        assertFalse(auth.token.contains("SECRET")); assertFalse(az.token.contains("AZURE-SECRET-KEY"))
    }

    @Test fun freeAllowanceUsedUpIsRefusedWithResetTimeAndNeverGoesToThePaidProvider() {
        start(llmLimit = 1)
        token = api.auth("123-456-789").token
        assertEquals("សួស្តី អ្នកទាំងអស់គ្នា។", api.translate("Bonjour.", "fr", emptyList(), CancelToken()))
        val e = assertThrows(ApiException::class.java) { api.translate("Bonjour encore.", "fr", emptyList(), CancelToken()) }
        assertEquals(402, e.status); assertEquals("free_exhausted", e.code); assertTrue(e.fatal)
        assertTrue("a reset time in the future: ${e.resetAt}", e.resetAt > System.currentTimeMillis() / 1000)
        // the session is refused the same way at the next Start
        val s = assertThrows(ApiException::class.java) { api.session() }
        assertEquals("free_exhausted", s.code)
        assertFalse("the paid provider was never called", seen.any { it.startsWith("/paid/") })

        // and the whole pipeline stops with exactly that refusal
        val fatal = ArrayList<ApiException>()
        val voice = object : Voice { override fun prepare(text: String, rate: Double): Voice.Prepared? = null; override fun play(p: Voice.Prepared, cancel: CancelToken) {} }
        val pipe = Pipeline(api, voice, object : Pipeline.Events { override fun onFatal(e: ApiException) { synchronized(fatal) { fatal.add(e) } } })
        try {
            pipe.submit(Signals.join(Signals.tones(10, mapOf(300.0 to 0.2))))
            val end = System.currentTimeMillis() + 5000
            while (synchronized(fatal) { fatal.isEmpty() } && System.currentTimeMillis() < end) Thread.sleep(20)
            assertEquals(listOf("free_exhausted"), synchronized(fatal) { fatal.map { it.code } })
        } finally { pipe.close() }
        assertFalse(seen.any { it.startsWith("/paid/") })
    }

    @Test fun azureVoiceAllowanceSpentFallsToTheNextVoiceNotToAnythingPaid() {
        start()
        token = api.auth("123-456-789").token
        val tokens = AzureTokenCache({ api.azureToken() })
        val azure = object : VoiceEngine {
            override val name = "azure"
            override fun prepare(text: String, rate: Double): Any = tokens.get().token
            override fun play(prepared: Any, cancel: CancelToken) {}
        }
        val device = object : VoiceEngine {
            override val name = "device"
            override fun prepare(text: String, rate: Double): Any = "device"
            override fun play(prepared: Any, cancel: CancelToken) {}
        }
        val changes = ArrayList<String>()
        // 4.2: the router in place of VoiceChain; the real server's refusal must lead to the next free voice, never a paid one
        val chain = VoiceRouter(listOf(azure, device), { listOf("azure", "gemini", "device") }, listOf("azure", "device"), listener = object : VoiceRouter.Listener {
            override fun onSwitch(from: String, to: String, why: VoiceRouter.SwitchReason) { changes.add("$from>$to:${why.wire}") }
        })
        assertEquals("AZURE-SHORT-LIVED-TOKEN", chain.prepare("a", 1.0)!!.data)

        api.usage(60.0, 990) // the phone reports the characters it sent to Azure: past 97 % of the 1000 free ones
        tokens.invalidate()
        assertEquals("device", chain.prepare("b", 1.0)!!.data)
        assertEquals(listOf("azure>device:quota"), changes)
        assertEquals(VoiceRouter.State.EXHAUSTED, chain.state("azure"))
        // the server no longer offers Azure for a new session either
        assertEquals(listOf("device"), api.session().tts)
    }

    @Test fun aTokenFromARemovedCodeAsksForTheCodeAgain() {
        start()
        token = "bm90LWEtdG9rZW4.bm9wZQ"
        val e = assertThrows(ApiException::class.java) { api.session() }
        assertTrue(e.unauthorized); assertTrue(e.fatal)
    }

    @Test fun aServerWithoutProvidersSaysSimulated() {
        dir.mkdirs()
        // an empty configuration: the PWA would run its demo engines; the Android app refuses to start
        val up = "http://127.0.0.1:${upstream.port}"
        val config = File(dir, "config.php"); config.writeText("<?php return ['access_codes' => ['123-456-789' => 'Papa']];")
        val port = ServerSocket(0).use { it.localPort }
        val pb = ProcessBuilder("php", "-S", "127.0.0.1:$port", "-t", phpDir.path).redirectErrorStream(true).redirectOutput(File(dir, "php.log"))
        pb.environment()["KHMERLIVE_CONFIG"] = config.path; pb.environment()["KHMERLIVE_DATA"] = File(dir, "data").path
        php = pb.start()
        api = ApiClient({ "http://127.0.0.1:$port" }, { token })
        var up2 = false
        for (i in 0 until 100) { if (api.ping()) { up2 = true; break }; Thread.sleep(50) }
        assertTrue("php did not start", up2)
        token = api.auth("123-456-789").token
        val s = api.session()
        assertTrue(s.simulated); assertEquals("demo", s.stt)
        assertTrue(up.isNotEmpty())
    }
}
