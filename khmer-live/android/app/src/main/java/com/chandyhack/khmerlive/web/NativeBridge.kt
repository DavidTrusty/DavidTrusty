package com.chandyhack.khmerlive.web

import android.webkit.JavascriptInterface
import com.chandyhack.khmerlive.AppState
import com.chandyhack.khmerlive.Prefs
import com.chandyhack.khmerlive.Status
import com.chandyhack.khmerlive.TranslateService
import com.chandyhack.khmerlive.core.Bookmarks

/**
 * `window.KhmerLiveNative` — bridge version 1, exactly the RawBridge of app/src/native/bridge.ts
 * plus one documented extra (mediaBookmarks). See docs/NATIVE_BRIDGE.md.
 *
 * SECURITY: every method first checks that the page currently shown in the WebView has the origin of
 * the configured web address ([Host.pageUrl], read on the UI thread at the moment of the call). Any
 * other page gets "" / "error" / nothing. Methods run on WebView's JavaBridge thread; UI work is posted.
 */
class NativeBridge(private val host: Host) {
    /** What the bridge needs from the activity (a fake in tests). */
    interface Host {
        val prefs: Prefs
        /** device token storage (Android Keystore AES-GCM in the app) */
        fun saveToken(token: String)
        fun clearToken()
        val shares: ShareStore
        val versionName: String
        val versionCode: Int
        val sdk: Int
        /** 4.1.1: battery facts for Diagnostics (what Android reports; nothing is changed) */
        fun power(): BridgeJson.Power = BridgeJson.Power()
        /** URL of the top-level page right now (read on the UI thread), or null */
        fun pageUrl(): String?
        fun baseUrl(): String
        fun send(action: String)
        fun startMedia()
        /** open the native live-media settings (voice, boost, previews) without starting anything */
        fun openMediaSettings()
        fun authenticate(id: String, title: String)
        fun canAuthenticate(): String
        fun checkUpdate()
        fun startUpdate()
        fun updateJson(): String
        fun startMeeting(title: String)
        fun stopMeeting()
        fun keepScreenOn(on: Boolean)
        fun saveFile(name: String, mime: String, b64: String): Boolean
        fun shareFile(name: String, mime: String, b64: String, text: String): Boolean
        fun printHtml(html: String, job: String)
        fun emitMedia()
        /** BridgeJson.permissions of the real Android state right now */
        fun permissionsJson(): String
        /** BridgeJson.device of the phone right now */
        fun deviceJson(originOk: Boolean): String
        /** show Android's own dialog for "microphone" | "camera" | "notifications"; the answer arrives as event "permissions" */
        fun requestPermission(name: String)
        /** open Android's settings page: "app" (this app's permissions) | "overlay" | "notifications" */
        fun openSettings(page: String)
        /** 3.8: read the text in a picture on the phone (ML Kit); the answer arrives as event "ocr" */
        fun ocr(id: String, dataUrl: String, script: String)
        /** 4.2: play [r] through the app's own player, exactly that provider (no substitute); the answer arrives as event "voicePreview" */
        fun previewVoice(r: BridgeJson.PreviewRequest) {}
        fun stopVoicePreview() {}
    }

    /** True only for a page of the configured origin. */
    fun allowed(): Boolean = OriginGuard.sameOrigin(host.pageUrl(), host.baseUrl())

    private inline fun <T> guarded(denied: T, f: () -> T): T = if (allowed()) try { f() } catch (_: Exception) { denied } else denied

    @JavascriptInterface fun info(): String = guarded("") { BridgeJson.info(host.versionName, host.versionCode, host.sdk) }

    @JavascriptInterface fun setSession(token: String?, serverUrl: String?, settingsJson: String?) = guarded(Unit) {
        val t = token?.trim().orEmpty()
        if (t.isEmpty() || t.length > 4096 || t.any { it < ' ' }) return@guarded
        // the API address the web app uses; empty → the web address itself. https only.
        val api = OriginGuard.apiBase(serverUrl?.takeIf { it.isNotBlank() && it != "undefined" && it != "null" } ?: host.baseUrl()) ?: return@guarded
        host.saveToken(t)
        host.prefs.baseUrl = api
        apply(BridgeJson.settings(settingsJson))
    }

    @JavascriptInterface fun clearSession() = guarded(Unit) {
        host.clearToken()
        if (AppState.snapshot.running) host.send(TranslateService.ACTION_STOP)
    }

    @JavascriptInterface fun startMedia(optionsJson: String?) = guarded(Unit) {
        apply(BridgeJson.settings(optionsJson))
        host.startMedia()
    }

    // ---- bridge 3 (3.4)
    /** Change live-media settings (e.g. {"voiceBoost":"strong"}) without starting; applies at once to a running session. */
    @JavascriptInterface fun setMediaOptions(optionsJson: String?) = guarded(Unit) { apply(BridgeJson.settings(optionsJson)) }
    @JavascriptInterface fun openMediaSettings() = guarded(Unit) { host.openMediaSettings() }
    /** Providers, timings, volume and route of the running or last live-media session. Never keys or text. */
    @JavascriptInterface fun mediaDiagnostics(): String = guarded("") {
        val p = host.prefs
        BridgeJson.diagnostics(AppState.snapshot.running, p.volume, p.voiceBoost, p.voiceChannel, p.pace, p.voiceMatch, lastEnd = p.lastSessionEnd,
            subs = BridgeJson.SubtitleSettings(p.liveOutput, p.subWindow, p.subDual, p.subSize, p.subOpacity, p.subBg, p.subLayout, p.subVisible),
            power = host.power(), appVersion = host.versionName, appCode = host.versionCode,
            outages = com.chandyhack.khmerlive.core.LiveMetrics.outages?.json() ?: p.outageLog.ifEmpty { "[]" },
            voiceOrder = com.chandyhack.khmerlive.core.VoiceRouter.effectiveOrder(p.voiceOrder, com.chandyhack.khmerlive.core.VoiceRouter.PROVIDERS))
    }

    // ---- bridge 9 (4.2): Settings → Voice → Compare voices plays each voice through the app's own player
    /** {id, provider: azure|gemini|device, voice: female|male|<Gemini preset>, text ≤ 300 chars} → event "voicePreview". Invalid → ignored. */
    @JavascriptInterface fun previewVoice(json: String?) = guarded(Unit) { BridgeJson.previewRequest(json)?.let { host.previewVoice(it) } }
    @JavascriptInterface fun stopVoicePreview() = guarded(Unit) { host.stopVoicePreview() }

    @JavascriptInterface fun stopMedia() = guarded(Unit) { host.send(TranslateService.ACTION_STOP) }
    @JavascriptInterface fun pauseMedia() = guarded(Unit) { host.send(TranslateService.ACTION_PAUSE) }
    @JavascriptInterface fun resumeMedia() = guarded(Unit) { host.send(TranslateService.ACTION_RESUME) }
    @JavascriptInterface fun skipMedia() = guarded(Unit) { host.send(TranslateService.ACTION_SKIP) }
    @JavascriptInterface fun replayMedia() = guarded(Unit) { host.send(TranslateService.ACTION_REPLAY) }

    // ---- bridge 8 (3.9): session transcript, memory only (AppState.history); text goes to the app's own page only
    /** The original and Khmer lines of the current or last Live media session, oldest first (at most 300). */
    @JavascriptInterface fun mediaTranscript(): String = guarded("[]") { BridgeJson.transcript(AppState.history.all()) }
    /** Say one transcript line again (only while the session runs; one voice request asked for by the user). */
    @JavascriptInterface fun replayMediaLine(id: Int) = guarded(Unit) {
        if (AppState.history.find(id)?.khmer == null) return@guarded
        TranslateService.replayLineId = id
        host.send(TranslateService.ACTION_REPLAY_LINE)
    }
    @JavascriptInterface fun clearMediaTranscript() = guarded(Unit) { AppState.clearHistory() }

    @JavascriptInterface fun mediaStatus(): String = guarded("") { mediaJson() }

    fun mediaJson(): String {
        val s = AppState.snapshot
        return BridgeJson.media(BridgeJson.Media(
            running = s.running, paused = s.status == Status.PAUSED,
            source = if (s.running) s.source else host.prefs.source,
            lang = s.lang, lastKhmer = s.lastKhmer, error = s.message, bookmarks = AppState.bookmarks.count(),
            state = s.status.name.lowercase(), until = s.waitUntil, endReason = s.endReason,
        ))
    }

    /** EXTRA (not in bridge.ts v1): the "remember this moment" marks, as JSON [{time,khmer,source,lang}]; taking empties the list. */
    @JavascriptInterface fun mediaBookmarks(): String = guarded("[]") {
        val out = Bookmarks.toJson(AppState.bookmarks.take())
        host.emitMedia()
        out
    }

    @JavascriptInterface fun pendingShares(): String = guarded("[]") { host.shares.pendingJson() }
    @JavascriptInterface fun readShare(id: String?, offset: Int, length: Int): String = guarded("") { host.shares.read(id ?: "", offset.toLong(), length) }
    @JavascriptInterface fun releaseShare(id: String?) = guarded(Unit) { host.shares.release(id ?: "") }

    @JavascriptInterface fun authenticate(id: String?, titleKm: String?) = guarded(Unit) {
        val i = id?.take(64).orEmpty()
        if (i.isNotEmpty()) host.authenticate(i, titleKm.orEmpty())
    }
    @JavascriptInterface fun canAuthenticate(): String = guarded("unavailable") { host.canAuthenticate() }

    @JavascriptInterface fun checkUpdate() = guarded(Unit) { host.checkUpdate() }
    @JavascriptInterface fun startUpdate() = guarded(Unit) { host.startUpdate() }
    @JavascriptInterface fun updateStatus(): String = guarded("") { host.updateJson() }

    @JavascriptInterface fun startMeetingService(titleKm: String?) = guarded(Unit) { host.startMeeting(titleKm.orEmpty().take(200)) }
    @JavascriptInterface fun stopMeetingService() = guarded(Unit) { host.stopMeeting() }
    @JavascriptInterface fun keepScreenOn(on: Boolean) = guarded(Unit) { host.keepScreenOn(on) }

    @JavascriptInterface fun saveFile(name: String?, mime: String?, base64: String?): String =
        guarded("error") { if (host.saveFile(name.orEmpty(), mime.orEmpty(), base64.orEmpty())) "saved" else "error" }

    @JavascriptInterface fun shareFile(name: String?, mime: String?, base64: String?, textKm: String?): String =
        guarded("error") { if (host.shareFile(name.orEmpty(), mime.orEmpty(), base64.orEmpty(), textKm.orEmpty())) "shared" else "error" }

    @JavascriptInterface fun printHtml(html: String?, jobName: String?) = guarded(Unit) { if (!html.isNullOrEmpty()) host.printHtml(html, jobName.orEmpty()) }

    // ---- permissions (bridge 2, 3.3.2): the page asks Android, it never guesses from a failed getUserMedia
    @JavascriptInterface fun permissions(): String = guarded("") { host.permissionsJson() }
    @JavascriptInterface fun requestPermission(name: String?) = guarded(Unit) { if (name in PERMISSION_NAMES) host.requestPermission(name!!) }
    /** bridge 5 (3.5.2): device, Android version, capture support, consent, service and battery state. A page of another origin gets only {originOk:false}. */
    @JavascriptInterface fun deviceStatus(): String = try {
        // a page of another address learns only that it is not the app's page (so it can say why nothing answers)
        if (allowed()) host.deviceJson(true) else "{\"bridge\":${BridgeJson.BRIDGE_VERSION},\"originOk\":false}"
    } catch (_: Exception) { "" }

    /** 3.8 camera translation: on-device text recognition of one JPEG/PNG data URL. Nothing leaves the phone. */
    @JavascriptInterface fun ocrImage(id: String?, dataUrl: String?, script: String?) = guarded(Unit) {
        val i = id.orEmpty()
        if (Regex("^[A-Za-z0-9_-]{1,40}$").matches(i)) host.ocr(i, dataUrl.orEmpty(), if (script in OCR_SCRIPTS) script!! else "auto")
    }

    @JavascriptInterface fun openAppSettings(page: String?) = guarded(Unit) { host.openSettings(if (page in SETTINGS_PAGES) page!! else "app") }

    private fun apply(s: BridgeJson.Settings) {
        val p = host.prefs
        s.spend?.let { p.spend = it }
        s.voice?.let { p.voice = it }
        s.voiceMatch?.let { p.voiceMatch = it } // 3.6; "male" / "female" also set the saved voice
        s.speed?.let { p.speed = it }
        s.volume?.let { p.volume = it }
        s.audioMode?.let { p.audioMode = it }
        s.pace?.let { p.pace = it }
        p.source = "media" // 3.3.3: the native service captures the device's internal sound only; whatever the page asks
        s.overlay?.let { p.overlay = it }
        s.overlaySubtitle?.let { p.overlaySubtitle = it }
        s.liveOutput?.let { p.liveOutput = it } // 3.9
        s.subWindow?.let { p.subWindow = it }
        s.subDual?.let { p.subDual = it }
        s.subSize?.let { p.subSize = it }
        s.subOpacity?.let { p.subOpacity = it }
        s.subBg?.let { p.subBg = it }
        s.subLayout?.let { p.subLayout = it }
        s.subVisible?.let { p.subVisible = it }
        s.detectTransitions?.let { p.detectTransitions = it }
        s.skipMusic?.let { p.skipMusic = it }
        s.pauseOnUnplug?.let { p.pauseOnUnplug = it }
        s.voiceBoost?.let { p.voiceBoost = it }
        s.register?.let { p.register = it } // 3.7
        s.glossary?.let { p.glossary = it }
        if (!AppState.snapshot.running) s.engine?.let { p.engine = it } // the engine cannot change while a session runs
        s.uiLang?.let { p.uiLang = it }
        s.voiceOrder?.let { p.voiceOrder = it } // 4.2: applies from the next sentence of a running session (no restart)
        s.geminiFemale?.let { p.geminiFemale = it }
        s.geminiMale?.let { p.geminiMale = it }
        if (AppState.snapshot.running) host.send(TranslateService.ACTION_REFRESH)
    }

    companion object {
        const val NAME = "KhmerLiveNative"
        val PERMISSION_NAMES = setOf("microphone", "camera", "notifications")
        val SETTINGS_PAGES = setOf("app", "overlay", "notifications", "battery")
        val OCR_SCRIPTS = setOf("auto", "latin", "chinese", "japanese", "korean", "devanagari")
        /** 4.2: camelCase allowed ("voicePreview"); letters only, so it can never break out of the script */
        private val EVENT = Regex("^[a-z][A-Za-z]{0,19}$")

        /** A JavaScript string literal for [s] (safe inside a script: quotes, backslashes, control characters, U+2028/9 and '<' escaped). */
        fun jsString(s: String): String = buildString(s.length + 16) {
            append('"')
            for (c in s) when {
                c == '"' -> append("\\\"")
                c == '\\' -> append("\\\\")
                c == '\n' -> append("\\n")
                c == '\r' -> append("\\r")
                c == '<' -> append("\\u003c")
                c < ' ' || c == ' ' || c == ' ' || c == '\u007f' -> append("\\u%04x".format(c.code))
                else -> append(c)
            }
            append('"')
        }

        /** The script that delivers an event to app/src/native/bridge.ts, or null for an invalid event name. */
        fun eventScript(event: String, json: String): String? {
            if (!EVENT.matches(event)) return null
            return "window.__klNative && window.__klNative.emit(${jsString(event)}, ${jsString(json)})"
        }
    }
}
