package com.chandyhack.khmerlive.web

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class BridgeJsonTest {
    @Test fun infoHasTheBridgeVersion() {
        val j = JSONObject(BridgeJson.info("3.0.0", 300, 35))
        assertEquals("android", j.getString("platform")); assertEquals(300, j.getInt("versionCode")); assertEquals(9, j.getInt("bridge")); assertEquals(35, j.getInt("sdk"))
    }

    @Test fun mediaStatusUsesTheBridgeNames() {
        val j = JSONObject(BridgeJson.media(BridgeJson.Media(true, false, "mic", "en", "សួស្តី", "", 2)))
        assertEquals("microphone", j.getString("source")); assertEquals("សួស្តី", j.getString("lastKhmer")); assertEquals(2, j.getInt("bookmarks"))
        assertEquals("playback", JSONObject(BridgeJson.media(BridgeJson.Media(false, false, "media", "", "", ""))).getString("source"))
        // every field of MediaStatus in bridge.ts is present
        for (k in listOf("running", "paused", "source", "lang", "lastKhmer", "error")) assert(j.has(k)) { k }
    }

    @Test fun mediaStatusSaysWhatTheSessionIsReallyDoing361() {
        val j = JSONObject(BridgeJson.media(BridgeJson.Media(true, false, "media", "en", "", "", 0, state = "waiting", until = 1234L)))
        assertEquals("waiting", j.getString("state")); assertEquals(1234L, j.getLong("until")); assertEquals("", j.getString("endReason"))
        val e = JSONObject(BridgeJson.media(BridgeJson.Media(false, false, "media", "", "", "Android stopped…", endReason = "screen_locked")))
        assertEquals("screen_locked", e.getString("endReason")); assertEquals(false, e.getBoolean("running"))
    }

    @Test fun diagnosticsCarryTheInterruptionLogButNoText361() {
        val m = com.chandyhack.khmerlive.core.LiveMetrics
        m.newSession(System.currentTimeMillis() - 3_600_000)
        m.continuity.down("no network"); m.continuity.up(); m.continuity.down("free service limit")
        val j = JSONObject(BridgeJson.diagnostics(true, 100, "normal", "media", "balanced", "auto", lastEnd = "user|1|3600"))
        assertEquals(2, j.getInt("interruptions")); assertEquals(1, j.getInt("recoveries")); assertEquals("free service limit", j.getString("interruptedNow"))
        assertTrue(j.getLong("sessionSeconds") >= 3599); assertEquals("user|1|3600", j.getString("lastEnd"))
        assertTrue(j.getString("continuityLog").contains("recovered after"))
        m.continuity.reset()
    }

    @Test fun settingsAreLenientAndValidated() {
        val s = BridgeJson.settings("""{"spend":"premium","voice":"male","speed":1.2,"volume":150,"audioMode":"only","source":"microphone","overlay":true,"pace":"x","uiLang":"en"}""")
        assertEquals("premium", s.spend); assertEquals("male", s.voice); assertEquals(120, s.speed); assertEquals(150, s.volume)
        assertEquals("only", s.audioMode); assertEquals("mic", s.source); assertEquals(true, s.overlay); assertNull(s.pace); assertEquals("en", s.uiLang)
        assertEquals(150, BridgeJson.settings("""{"speed":2}""").speed) // factor 2 → 200 % → clamped to 150
        assertEquals(70, BridgeJson.settings("""{"speed":9}""").speed) // 9 is read as 9 % → clamped to 70
        assertEquals(70, BridgeJson.settings("""{"speed":0.1}""").speed)
        assertNull(BridgeJson.settings("""{"spend":"unlimited"}""").spend) // only the three known modes; the server caps anyway
        assertEquals(BridgeJson.Settings(), BridgeJson.settings("undefined"))
        assertEquals(BridgeJson.Settings(), BridgeJson.settings(null))
        assertNull(BridgeJson.settings("""{"overlay":"yes"}""").overlay)
    }

    @Test fun pauseOnUnplugIsOptionalAndBooleanOnly() {
        assertEquals(false, BridgeJson.settings("""{"pauseOnUnplug":false,"uiLang":"km"}""").pauseOnUnplug)
        assertEquals("km", BridgeJson.settings("""{"pauseOnUnplug":false,"uiLang":"km"}""").uiLang)
        assertEquals(true, BridgeJson.settings("""{"pauseOnUnplug":true}""").pauseOnUnplug)
        assertNull(BridgeJson.settings("""{"uiLang":"en"}""").pauseOnUnplug) // absent: the native default (on) stays
        assertNull(BridgeJson.settings("""{"pauseOnUnplug":"no"}""").pauseOnUnplug)
        assertNull(BridgeJson.settings("""{"pauseOnUnplug":0}""").pauseOnUnplug)
    }

    @Test fun deviceStatusNamesThePhoneAndWhatCouldStopLiveMediaWithoutGatingOnTheMaker() {
        fun dev(maker: String, brand: String, exempt: Boolean = false, restricted: Boolean = false, sdk: Int = 34) = JSONObject(BridgeJson.device(BridgeJson.Device(
            maker, brand, "M1", "14", sdk, "3.5.2", 30502, "com.google.android.webview 130", com.chandyhack.khmerlive.core.DeviceFacts.captureSupported(sdk),
            "denied", false, false, exempt, restricted, true, false, true)))
        val x = dev("Xiaomi", "Redmi")
        assertEquals("xiaomi", x.getString("family")); assertEquals(true, x.getBoolean("captureSupported")); assertEquals("denied", x.getString("consent"))
        assertEquals("battery_optimised", x.getJSONArray("risks").getString(0)); assertEquals(30502, x.getInt("versionCode")); assertEquals(9, x.getInt("bridge"))
        assertEquals(0, dev("Xiaomi", "POCO", exempt = true).getJSONArray("risks").length())
        // capture support is the same for every maker: only the Android version decides
        for ((m, b) in listOf("samsung" to "samsung", "Xiaomi" to "POCO", "OPPO" to "OPPO", "vivo" to "vivo", "Google" to "google", "HMD" to "Nokia"))
            assertEquals(true, dev(m, b).getBoolean("captureSupported"))
        assertEquals(0, dev("samsung", "samsung").getJSONArray("risks").length()) // not exempt, but not a strict system: no warning
        assertEquals("background_restricted", dev("samsung", "samsung", restricted = true).getJSONArray("risks").getString(0))
        for (k in x.keys()) assert(!Regex("key|token|secret|text|khmer|transcript", RegexOption.IGNORE_CASE).containsMatchIn(k)) { k }
    }

    @Test fun engineChoiceIsStandardOrGeminiOnly() {
        assertEquals("gemini", BridgeJson.settings("""{"engine":"gemini"}""").engine)
        assertEquals("standard", BridgeJson.settings("""{"engine":"standard"}""").engine)
        assertNull(BridgeJson.settings("""{"engine":"paid"}""").engine)   // unknown: the stored choice stays
        assertNull(BridgeJson.settings("""{"uiLang":"km"}""").engine)
        val j = JSONObject(BridgeJson.diagnostics(false, 100, "normal", "media", "balanced"))
        for (k in listOf("engine", "engineActive", "engineFallback", "liveModel", "liveState", "liveReconnections", "capture", "feedback")) assert(j.has(k)) { k }
    }

    @Test fun liveMediaDiagnosticsHoldProvidersTimingsAndVoiceButNoTextOrKeys() {
        val m = com.chandyhack.khmerlive.core.LiveMetrics
        m.newSession(1000)
        m.sttProvider = "groq-whisper-turbo"; m.translateProvider = "gemini-flash-lite"; m.voiceEngine = "device"; m.voiceName = "com.google.android.tts / km-kh-x-khm-local"
        m.fallback = "natural voice (Azure) not offered by the server"; m.route = "bluetooth"; m.boostDb = 6.0; m.captureBufferMs = 1000
        m.latency.cut(1, 3000); m.latency.stt(1, 400, 250); m.latency.translateStart(1); m.latency.translated(1, 600, 350, 500); m.latency.voiceReady(1, 200); m.latency.voiceStart(1)
        val raw = BridgeJson.diagnostics(true, 120, "strong", "media", "balanced")
        val j = JSONObject(raw)
        assertEquals(9, j.getInt("bridge")); assertEquals("groq-whisper-turbo", j.getString("sttProvider")); assertEquals("device", j.getString("voiceEngine"))
        assertEquals(400, j.getInt("sttMs")); assertEquals(250, j.getInt("sttProviderMs")); assertEquals(600, j.getInt("translateMs")); assertEquals(200, j.getInt("voiceFirstAudioMs"))
        assertEquals(120, j.getInt("volumePercent")); assertEquals("strong", j.getString("boost")); assertEquals(6.0, j.getDouble("boostDb"), 0.01)
        assertEquals("bluetooth", j.getString("route")); assertEquals("media", j.getString("channel")); assertEquals(1, j.getInt("samples"))
        for (k in listOf("totalMs", "queueMs", "segmentMs", "fallback", "frameMs", "captureBufferMs", "mediaVolume", "deviceTts")) assert(j.has(k)) { k }
        // nothing that could hold a secret or spoken content
        for (k in j.keys()) assert(!Regex("key|token|secret|text|khmer|transcript", RegexOption.IGNORE_CASE).containsMatchIn(k)) { k }
        m.newSession(2000)
        assert(JSONObject(BridgeJson.diagnostics(false, 100, "normal", "media", "balanced")).isNull("totalMs"))
    }

    @Test fun styleAndDictionaryAreReadLeniently() {
        val s = BridgeJson.settings("""{"register":"formal","glossary":"A = ក"}""")
        assertEquals("formal", s.register); assertEquals("A = ក", s.glossary)
        assertEquals("everyday", BridgeJson.settings("""{"register":"natural"}""").register)
        assertEquals(null, BridgeJson.settings("""{"register":"shouty","glossary":42}""").register)
        assertEquals(null, BridgeJson.settings("""{"glossary":42}""").glossary)
        assertEquals(com.chandyhack.khmerlive.core.Glossary.KEEP_CHARS, BridgeJson.settings("{\"glossary\":\"${"x".repeat(50000)}\"}").glossary!!.length)
    }

    @Test fun voiceMatchingIsReadFromTheWebAppAndReportedHonestly() {
        assertEquals("auto", BridgeJson.settings("""{"voiceMatch":"auto"}""").voiceMatch)
        assertEquals("original", BridgeJson.settings("""{"voiceMatch":"original"}""").voiceMatch)
        assertNull(BridgeJson.settings("""{"voiceMatch":"clone"}""").voiceMatch) // unknown: the stored choice stays
        val m = com.chandyhack.khmerlive.core.LiveMetrics
        m.newSession(1000); m.engineActive = "standard"
        var j = JSONObject(BridgeJson.diagnostics(true, 100, "normal", "media", "balanced", "female"))
        assertEquals("female", j.getString("voiceMatch")); assert(j.getString("dubActive").startsWith("no")); assert(j.isNull("dubSpeaker")); assert(j.isNull("dubConfidence"))
        j = JSONObject(BridgeJson.diagnostics(true, 100, "normal", "media", "balanced", "auto"))
        assertEquals("not started yet", j.getString("dubActive"))

        val stats = com.chandyhack.khmerlive.core.SpeakerTracker.Stats(2, 1, 3, 0, 118, 0.8, "", 2)
        m.voiceEngine = "azure"; m.voiceName = "km-KH-PisethNeural"
        m.dubDecision(com.chandyhack.khmerlive.core.VoiceStyle("male", 0, 2, true, false, 0.8, ""), stats, 3.2, true, 5000)
        j = JSONObject(BridgeJson.diagnostics(true, 100, "normal", "media", "balanced", "auto"))
        assert(j.getString("dubActive").startsWith("yes")); assert(j.getString("dubVoice").startsWith("male")); assert(j.getString("dubVoice").contains("Piseth"))
        assertEquals(2, j.getInt("dubSpeaker")); assertEquals(2, j.getInt("dubSpeakers")); assertEquals(1, j.getInt("dubSwitches")); assertEquals(118, j.getInt("dubF0"))
        assertEquals(0.8, j.getDouble("dubConfidence"), 0.001); assertEquals(3.2, j.getDouble("dubAnalysisMs"), 0.001); assert(j.getString("dubEvents").contains("speaker 2 male"))

        // an uncertain recording: said to be the fallback, with the reason, and no confidence is invented
        m.dubDecision(com.chandyhack.khmerlive.core.VoiceStyle("male", 0, 2, false, true, null, "steady_tone"), stats, 2.0, true, 6000)
        j = JSONObject(BridgeJson.diagnostics(true, 100, "normal", "media", "balanced", "auto"))
        assert(j.getString("dubActive").startsWith("fallback")); assert(j.getString("dubActive").contains("music")); assert(j.isNull("dubConfidence")); assert(j.getBoolean("dubHeld"))

        // the phone's own voice has one Khmer voice: never reported as matching
        m.voiceEngine = "device"
        m.dubDecision(com.chandyhack.khmerlive.core.VoiceStyle("female", 0, 1, true, false, 0.9, ""), stats, 2.0, true, 7000)
        j = JSONObject(BridgeJson.diagnostics(true, 100, "normal", "media", "balanced", "auto"))
        assert(j.getString("dubActive").startsWith("no")); assert(j.getString("dubActive").contains("one Khmer voice"))
        for (k in j.keys()) assert(!Regex("key|token|secret|text|khmer|transcript", RegexOption.IGNORE_CASE).containsMatchIn(k)) { k }
        m.newSession(9000)
        assert(JSONObject(BridgeJson.diagnostics(false, 100, "normal", "media", "balanced", "auto")).isNull("dubSpeaker"))
    }

    /** 4.1.1: Connection and continuity facts for Diagnostics; nothing secret and no words heard or translated. */
    @Test fun diagnosticsCarryTheConnectivityReportWithoutSecrets() {
        val m = com.chandyhack.khmerlive.core.LiveMetrics
        m.newSession(1000)
        m.netType = "wifi"; m.netValidated = true; m.backendReachable = true; m.backendPingMs = 120; m.downCause = "provider"
        m.lastTranslatedAt = 5000; m.probes = 3; m.fgs = true
        m.failure(com.chandyhack.khmerlive.core.ApiException(503, "provider_unavailable", 0, "", 30_000, "provider_error"), com.chandyhack.khmerlive.core.NetCause.PROVIDER, 4000)
        val log = com.chandyhack.khmerlive.core.OutageLog()
        log.add("down", "service trouble (HTTP 503 provider_unavailable)", 503)
        log.add("down", "Bearer eyJhbGciOiJIUzI1NiJ9abcdefghijklmnopqrstuvwxyz and the words hello there")
        val raw = BridgeJson.diagnostics(true, 100, "normal", "media", "balanced", power = BridgeJson.Power(ignoringOptimizations = false, powerSave = true, standbyBucket = "active"),
            appVersion = "4.1.1", appCode = 41100, outages = log.json())
        val j = JSONObject(raw)
        assertEquals("wifi", j.getJSONObject("net").getString("type")); assertTrue(j.getJSONObject("net").getBoolean("validated"))
        assertEquals(120, j.getJSONObject("backend").getInt("pingMs")); assertEquals("provider", j.getString("downCause"))
        assertEquals(503, j.getJSONObject("lastError").getInt("status")); assertEquals("provider", j.getJSONObject("lastError").getString("cause"))
        assertEquals(3, j.getInt("probes")); assertTrue(j.getBoolean("fgs")); assertEquals("granted", j.getString("consent"))
        assertTrue(j.getJSONObject("battery").getBoolean("powerSave")); assertEquals("active", j.getJSONObject("battery").getString("standbyBucket"))
        assertEquals("4.1.1", j.getString("appVersion")); assertEquals(41100, j.getInt("appCode"))
        assertEquals(2, j.getJSONArray("events").length())
        assertTrue(!raw.contains("eyJhbGciOiJIUzI1NiJ9abcdefghijklmnopqrstuvwxyz"))
        m.newSession(9000)
        val after = JSONObject(BridgeJson.diagnostics(false, 100, "normal", "media", "balanced"))
        assertEquals("", after.getString("downCause")); assertTrue(after.isNull("lastError")); assertEquals(0, after.getJSONArray("events").length())
    }

    /** 4.2 bridge 9: voice order and Gemini presets from the page, validated; anything else ignored. */
    @Test fun bridge9SettingsAreValidated() {
        val ok = BridgeJson.settings("""{"voiceOrder":["gemini","azure","device"],"geminiFemale":"Kore","geminiMale":"Puck"}""")
        assertEquals(listOf("gemini", "azure", "device"), ok.voiceOrder); assertEquals("Kore", ok.geminiFemale); assertEquals("Puck", ok.geminiMale)
        for (bad in listOf("""{"voiceOrder":["azure","hologram"]}""", """{"voiceOrder":["azure","azure"]}""", """{"voiceOrder":[]}""",
                """{"voiceOrder":"azure,device"}""", """{"voiceOrder":[1,2]}""", """{"voiceOrder":["azure","gemini","device","local"]}""")) assertNull(bad, BridgeJson.settings(bad).voiceOrder)
        val presets = BridgeJson.settings("""{"geminiFemale":"Ko re","geminiMale":"<script>"}""")
        assertNull(presets.geminiFemale); assertNull(presets.geminiMale)
        assertEquals("", BridgeJson.settings("""{"geminiMale":""}""").geminiMale) // back to the owner's default
        assertNull(BridgeJson.settings("""{"geminiMale":"${"a".repeat(25)}"}""").geminiMale)
    }

    @Test fun previewRequestsAreValidated() {
        val r = BridgeJson.previewRequest("""{"id":"p-1","provider":"gemini","voice":"Kore","text":" សួស្តី "}""")!!
        assertEquals("p-1", r.id); assertEquals("gemini", r.provider); assertEquals("Kore", r.voice); assertEquals("សួស្តី", r.text)
        assertEquals("male", BridgeJson.previewRequest("""{"id":"a","provider":"azure","voice":"male","text":"ក"}""")!!.voice)
        for (bad in listOf(
            """{"id":"a","provider":"azure","voice":"Kore","text":"ក"}""", // a preset is only a Gemini thing
            """{"id":"a b","provider":"azure","voice":"male","text":"ក"}""",
            """{"id":"a","provider":"local","voice":"male","text":"ក"}""",
            """{"id":"a","provider":"device","voice":"female","text":""}""",
            """{"id":"a","provider":"device","voice":"female","text":"${"ក".repeat(301)}"}""",
            "not json", "")) assertNull(bad.take(60), BridgeJson.previewRequest(bad))
        assertTrue(BridgeJson.previewRequest("""{"id":"a","provider":"device","voice":"female","text":"${"ក".repeat(300)}"}""") != null)
    }

    @Test fun voicePreviewEventShape() {
        val ok = JSONObject(BridgeJson.voicePreview("p1", true, "azure", "km-KH-PisethNeural"))
        assertEquals(setOf("id", "ok", "provider", "voiceName"), ok.keys().asSequence().toSet())
        assertTrue(ok.getBoolean("ok")); assertEquals("km-KH-PisethNeural", ok.getString("voiceName"))
        val no = JSONObject(BridgeJson.voicePreview("p2", false, "gemini", "", "quota", 1_800_000_000_000))
        assertEquals("quota", no.getJSONObject("error").getString("cause")); assertEquals(1_800_000_000_000, no.getJSONObject("error").getLong("untilMs"))
        assertTrue(!JSONObject(BridgeJson.voicePreview("p3", false, "device", "", "not_offered")).getJSONObject("error").has("untilMs"))
        assertTrue(com.chandyhack.khmerlive.web.NativeBridge.eventScript("voicePreview", "{}") != null)
        assertNull(com.chandyhack.khmerlive.web.NativeBridge.eventScript("voice-preview", "{}"))
    }

    @Test fun diagnosticsCarryTheVoiceManagerState() {
        val m = com.chandyhack.khmerlive.core.LiveMetrics
        m.newSession(1000)
        val none = JSONObject(BridgeJson.diagnostics(false, 100, "normal", "media", "balanced", voiceOrder = listOf("gemini", "azure", "device"))).getJSONObject("voices")
        assertEquals(setOf("active", "activeName", "order", "states", "switches", "azureRes"), none.keys().asSequence().toSet())
        assertEquals("gemini", none.getJSONArray("order").getString(0)); assertEquals(0, none.getJSONArray("states").length())
        val failing = object : com.chandyhack.khmerlive.core.VoiceEngine {
            override val name = "azure"
            override fun prepare(text: String, rate: Double): Any = throw com.chandyhack.khmerlive.core.ApiException(402, "free_exhausted", 4_102_444_800)
            override fun play(prepared: Any, cancel: com.chandyhack.khmerlive.core.CancelToken) {}
        }
        val device = object : com.chandyhack.khmerlive.core.VoiceEngine {
            override val name = "device"
            override fun prepare(text: String, rate: Double): Any = "x"
            override fun play(prepared: Any, cancel: com.chandyhack.khmerlive.core.CancelToken) {}
        }
        val r = com.chandyhack.khmerlive.core.VoiceRouter(listOf(failing, device), { listOf("azure", "device") }, listOf("azure", "device"))
        r.prepare("ក", 1.0)
        m.voiceRouter = r; m.voiceEngine = "device"; m.voiceName = "engine / km"; m.azureRes = "backup"
        val v = JSONObject(BridgeJson.diagnostics(true, 100, "normal", "media", "balanced")).getJSONObject("voices")
        assertEquals("device", v.getString("active")); assertEquals("backup", v.getString("azureRes"))
        val st = v.getJSONArray("states")
        assertEquals("azure", st.getJSONObject(0).getString("id")); assertEquals("exhausted", st.getJSONObject(0).getString("state"))
        assertEquals(4_102_444_800_000, st.getJSONObject(0).getLong("untilMs")); assertEquals("ready", st.getJSONObject(1).getString("state"))
        assertEquals(0, v.getInt("switches"))
        m.newSession(2000)
    }
}
