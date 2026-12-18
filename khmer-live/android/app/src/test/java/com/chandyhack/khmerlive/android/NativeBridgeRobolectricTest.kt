package com.chandyhack.khmerlive.android

import android.content.Context
import com.chandyhack.khmerlive.AppState
import com.chandyhack.khmerlive.Prefs
import com.chandyhack.khmerlive.TranslateService
import com.chandyhack.khmerlive.web.NativeBridge
import com.chandyhack.khmerlive.web.ShareStore
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment

/** Robolectric: the bridge answers only pages of the configured origin, and does what bridge.ts expects. */
@RunWith(RobolectricTestRunner::class)
class NativeBridgeRobolectricTest {
    @get:Rule val tmp = TemporaryFolder()

    private inner class FakeHost(override val prefs: Prefs, override val shares: ShareStore) : NativeBridge.Host {
        var page: String? = "https://live.chandyhack.com/#/media"
        var token: String? = null
        val sent = ArrayList<String>()
        val calls = ArrayList<String>()
        override val versionName = "3.0.0"
        override val versionCode = 300
        override val sdk = 36
        override fun saveToken(token: String) { this.token = token }
        override fun clearToken() { token = null }
        override fun pageUrl() = page
        override fun baseUrl() = prefs.webUrl
        override fun send(action: String) { sent.add(action) }
        override fun startMedia() { calls.add("startMedia") }
        override fun openMediaSettings() { calls.add("openMediaSettings") }
        override fun authenticate(id: String, title: String) { calls.add("auth $id") }
        override fun canAuthenticate() = "yes"
        override fun checkUpdate() { calls.add("check") }
        override fun startUpdate() { calls.add("update") }
        override fun updateJson() = "{\"state\":\"idle\"}"
        override fun startMeeting(title: String) { calls.add("meeting $title") }
        override fun stopMeeting() { calls.add("stopMeeting") }
        override fun keepScreenOn(on: Boolean) { calls.add("screen $on") }
        override fun saveFile(name: String, mime: String, b64: String) = true.also { calls.add("save $name") }
        override fun shareFile(name: String, mime: String, b64: String, text: String) = true.also { calls.add("share $name") }
        override fun printHtml(html: String, job: String) { calls.add("print $job") }
        override fun emitMedia() { calls.add("emitMedia") }
        override fun permissionsJson() = "{\"microphone\":\"granted\"}"
        override fun deviceJson(originOk: Boolean) = "{\"model\":\"M1\",\"originOk\":$originOk}"
        override fun requestPermission(name: String) { calls.add("ask $name") }
        override fun openSettings(page: String) { calls.add("settings $page") }
        override fun ocr(id: String, dataUrl: String, script: String) { calls.add("ocr $id $script ${dataUrl.length}") }
        override fun previewVoice(r: com.chandyhack.khmerlive.web.BridgeJson.PreviewRequest) { calls.add("preview ${r.id} ${r.provider} ${r.voice}") }
        override fun stopVoicePreview() { calls.add("stopPreview") }
    }

    private lateinit var host: FakeHost
    private lateinit var bridge: NativeBridge

    @Before fun setUp() {
        val ctx: Context = RuntimeEnvironment.getApplication()
        ctx.getSharedPreferences("settings", Context.MODE_PRIVATE).edit().clear().commit()
        host = FakeHost(Prefs(ctx), ShareStore(tmp.newFolder("shares")))
        bridge = NativeBridge(host)
        AppState.sessionEnded()
    }

    @Test fun defaultAddressIsTheProductionSubdomain() = assertEquals("https://live.chandyhack.com/", host.prefs.webUrl)

    @Test fun answersTheAppOrigin() {
        val info = JSONObject(bridge.info())
        assertEquals(9, info.getInt("bridge")); assertEquals("android", info.getString("platform"))
        assertEquals("playback", JSONObject(bridge.mediaStatus()).getString("source"))
        assertEquals("saved", bridge.saveFile("a.docx", "application/octet-stream", "AA=="))
        bridge.keepScreenOn(true)
        bridge.startMeetingService("ប្រជុំ")
        assertEquals(listOf("save a.docx", "screen true", "meeting ប្រជុំ"), host.calls)
    }

    @Test fun ocrIsOnlyForTheAppPageWithAValidIdAndAKnownScript() {
        bridge.ocrImage("frame-1", "data:image/jpeg;base64,AA==", "chinese")
        bridge.ocrImage("frame-2", "data:image/jpeg;base64,AA==", "klingon") // unknown script → auto
        bridge.ocrImage("bad id!", "data:image/jpeg;base64,AA==", "latin")  // refused: id
        bridge.ocrImage(null, "x", "latin")
        assertEquals(listOf("ocr frame-1 chinese 27", "ocr frame-2 auto 27"), host.calls)
    }

    @Test fun transcriptIsMemoryOnlyAndOnlyForTheAppPage() {
        AppState.clearHistory()
        AppState.heard(5, "hello", "en"); AppState.translated(5, "សួស្តី")
        val arr = org.json.JSONArray(bridge.mediaTranscript())
        assertEquals(1, arr.length()); assertEquals("សួស្តី", arr.getJSONObject(0).getString("khmer")); assertEquals("hello", arr.getJSONObject(0).getString("source"))
        bridge.replayMediaLine(99) // unknown line: nothing is sent
        org.junit.Assert.assertFalse(host.sent.any { it.contains("REPLAY_LINE") })
        host.page = "https://evil.example/"
        assertEquals("[]", bridge.mediaTranscript())
        host.page = null
        assertEquals("[]", bridge.mediaTranscript())
        bridge.clearMediaTranscript() // refused for another page: still there
        assertEquals(1, AppState.history.all().size)
        AppState.clearHistory()
    }

    /** 4.2 bridge 9: voice order and presets persist; previews only for the app page and valid requests. */
    @Test fun voiceManagerSettingsAndPreviews() {
        assertEquals(listOf("azure", "gemini", "device"), host.prefs.voiceOrder)
        bridge.setMediaOptions("""{"voiceOrder":["gemini","azure","device"],"geminiFemale":"Kore","geminiMale":"Puck"}""")
        assertEquals(listOf("gemini", "azure", "device"), host.prefs.voiceOrder)
        assertEquals("Kore", host.prefs.geminiFemale); assertEquals("Puck", host.prefs.geminiMale)
        bridge.setMediaOptions("""{"voiceOrder":["hologram"],"geminiMale":"no way"}""") // ignored
        assertEquals(listOf("gemini", "azure", "device"), host.prefs.voiceOrder); assertEquals("Puck", host.prefs.geminiMale)
        bridge.setMediaOptions("""{"geminiMale":""}""")
        assertEquals("", host.prefs.geminiMale)
        val d = JSONObject(bridge.mediaDiagnostics()).getJSONObject("voices")
        assertEquals("gemini", d.getJSONArray("order").getString(0))
        bridge.previewVoice("""{"id":"p1","provider":"azure","voice":"male","text":"សួស្តី"}""")
        bridge.previewVoice("""{"id":"p2","provider":"azure","voice":"Kore","text":"សួស្តី"}""") // invalid: not even answered
        bridge.stopVoicePreview()
        assertEquals(listOf("preview p1 azure male", "stopPreview"), host.calls)
        host.page = "https://evil.example.com/"
        bridge.previewVoice("""{"id":"p3","provider":"device","voice":"female","text":"សួស្តី"}"""); bridge.stopVoicePreview()
        bridge.setMediaOptions("""{"voiceOrder":["device","azure","gemini"]}""")
        assertEquals(2, host.calls.size); assertEquals(listOf("gemini", "azure", "device"), host.prefs.voiceOrder)
    }

    @Test fun refusesEveryOtherPage() {
        for (page in listOf("https://evil.example/", "http://live.chandyhack.com/", "https://live.chandyhack.com.evil.com/", "about:blank", null)) {
            host.page = page
            assertEquals("", bridge.info())
            assertEquals("", bridge.mediaStatus())
            assertEquals("[]", bridge.pendingShares())
            assertEquals("", bridge.readShare("x", 0, 10))
            assertEquals("error", bridge.saveFile("a", "text/plain", "AA=="))
            assertEquals("error", bridge.shareFile("a", "text/plain", "AA==", ""))
            assertEquals("unavailable", bridge.canAuthenticate())
            assertEquals("", bridge.updateStatus())
            bridge.setSession("tok", "https://live.chandyhack.com/", "{}")
            bridge.startMedia("{}"); bridge.stopMedia(); bridge.startMeetingService("x"); bridge.printHtml("<p>", "j"); bridge.authenticate("1", "t")
            bridge.ocrImage("a1", "data:image/jpeg;base64,AA==", "latin")
            assertNull(host.token)
            assertTrue("$page: ${host.calls} ${host.sent}", host.calls.isEmpty() && host.sent.isEmpty())
        }
    }

    @Test fun followsAChangedWebAddress() {
        host.prefs.webUrl = "https://example.org/khmerlive/"
        assertEquals("", bridge.info()) // the old origin lost the bridge
        host.page = "https://example.org/khmerlive/#/"
        assertTrue(bridge.info().isNotEmpty())
    }

    @Test fun sessionIsHandedOverForTheMediaService() {
        bridge.setSession("device-token", "https://live.chandyhack.com/api/", """{"voice":"male","spend":"free","speed":1.1}""")
        assertEquals("device-token", host.token)
        assertEquals("https://live.chandyhack.com", host.prefs.baseUrl)
        assertEquals("male", host.prefs.voice); assertEquals(110, host.prefs.speed)
        // an http server address is refused, nothing is stored
        host.token = null
        bridge.setSession("t2", "http://evil.example/", "{}")
        assertNull(host.token)
        bridge.clearSession()
        assertNull(host.token)
    }

    @Test fun mediaControlsDriveTheService() {
        bridge.startMedia("""{"source":"microphone","audioMode":"mixed"}""")
        // 3.3.3: the page cannot put the native service on the microphone; Live Media is internal audio only
        assertEquals("media", host.prefs.source); assertEquals("mixed", host.prefs.audioMode)
        host.prefs.source = "mic"; bridge.startMedia("""{"source":"playback"}"""); assertEquals("media", host.prefs.source)
        bridge.pauseMedia(); bridge.resumeMedia(); bridge.skipMedia(); bridge.replayMedia(); bridge.stopMedia()
        assertEquals(listOf(TranslateService.ACTION_PAUSE, TranslateService.ACTION_RESUME, TranslateService.ACTION_SKIP, TranslateService.ACTION_REPLAY, TranslateService.ACTION_STOP), host.sent)
        assertEquals(listOf("startMedia", "startMedia"), host.calls)
    }

    @Test fun sharesAndBookmarks() {
        val item = host.shares.add("audio", "voice.ogg", "audio/ogg", byteArrayOf(1, 2, 3).inputStream())
        val list = JSONArray(bridge.pendingShares())
        assertEquals(item.id, list.getJSONObject(0).getString("id"))
        assertEquals("AQID", bridge.readShare(item.id, 0, 512 * 1024))
        bridge.releaseShare(item.id)
        assertEquals("[]", bridge.pendingShares())

        AppState.bookmarks.add(com.chandyhack.khmerlive.core.Bookmarks.Mark(1, "ខ្មែរ", "english", "en"))
        assertEquals(1, JSONObject(bridge.mediaStatus()).getInt("bookmarks"))
        assertEquals("ខ្មែរ", JSONArray(bridge.mediaBookmarks()).getJSONObject(0).getString("khmer"))
        assertEquals("[]", bridge.mediaBookmarks())
    }
}
