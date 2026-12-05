package com.chandyhack.khmerlive.web

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class BridgeJsonTest {
    @Test fun infoHasTheBridgeVersion() {
        val j = JSONObject(BridgeJson.info("3.0.0", 300, 35))
        assertEquals("android", j.getString("platform")); assertEquals(300, j.getInt("versionCode")); assertEquals(5, j.getInt("bridge")); assertEquals(35, j.getInt("sdk"))
    }

    @Test fun mediaStatusUsesTheBridgeNames() {
        val j = JSONObject(BridgeJson.media(BridgeJson.Media(true, false, "mic", "en", "សួស្តី", "", 2)))
        assertEquals("microphone", j.getString("source")); assertEquals("សួស្តី", j.getString("lastKhmer")); assertEquals(2, j.getInt("bookmarks"))
        assertEquals("playback", JSONObject(BridgeJson.media(BridgeJson.Media(false, false, "media", "", "", ""))).getString("source"))
        // every field of MediaStatus in bridge.ts is present
        for (k in listOf("running", "paused", "source", "lang", "lastKhmer", "error")) assert(j.has(k)) { k }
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
        assertEquals("battery_optimised", x.getJSONArray("risks").getString(0)); assertEquals(30502, x.getInt("versionCode")); assertEquals(5, x.getInt("bridge"))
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
        assertEquals(5, j.getInt("bridge")); assertEquals("groq-whisper-turbo", j.getString("sttProvider")); assertEquals("device", j.getString("voiceEngine"))
        assertEquals(400, j.getInt("sttMs")); assertEquals(250, j.getInt("sttProviderMs")); assertEquals(600, j.getInt("translateMs")); assertEquals(200, j.getInt("voiceFirstAudioMs"))
        assertEquals(120, j.getInt("volumePercent")); assertEquals("strong", j.getString("boost")); assertEquals(6.0, j.getDouble("boostDb"), 0.01)
        assertEquals("bluetooth", j.getString("route")); assertEquals("media", j.getString("channel")); assertEquals(1, j.getInt("samples"))
        for (k in listOf("totalMs", "queueMs", "segmentMs", "fallback", "frameMs", "captureBufferMs", "mediaVolume", "deviceTts")) assert(j.has(k)) { k }
        // nothing that could hold a secret or spoken content
        for (k in j.keys()) assert(!Regex("key|token|secret|text|khmer|transcript", RegexOption.IGNORE_CASE).containsMatchIn(k)) { k }
        m.newSession(2000)
        assert(JSONObject(BridgeJson.diagnostics(false, 100, "normal", "media", "balanced")).isNull("totalMs"))
    }
}
