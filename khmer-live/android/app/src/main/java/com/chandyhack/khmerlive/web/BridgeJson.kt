package com.chandyhack.khmerlive.web

import org.json.JSONArray
import org.json.JSONObject

/**
 * JSON shapes of the bridge (app/src/native/bridge.ts, bridge version 1) and the lenient parsing of
 * what the web app hands over. Pure (org.json only), unit-tested.
 */
object BridgeJson {
    // 2 (3.3.2): permissions(), requestPermission(), openAppSettings(), event "permissions"
    // 3 (3.4): mediaDiagnostics(), setMediaOptions(), openMediaSettings()
    // 5 (3.5.2): deviceStatus() (device, Android, capture support, consent, service, battery), openAppSettings("battery")
    // 4 (3.5): setMediaOptions({engine}), engine and Gemini Live facts in mediaDiagnostics()
    // 7 (3.8): ocrImage(id, dataUrl, script) → event "ocr" (on-device ML Kit text recognition)
    // 8 (3.9): mediaTranscript(), replayMediaLine(id), clearMediaTranscript()
    // 9 (4.2): setMediaOptions({voiceOrder, geminiFemale, geminiMale}), previewVoice(json) → event "voicePreview",
    //          stopVoicePreview(), mediaDiagnostics().voices
    const val BRIDGE_VERSION = 9

    fun info(versionName: String, versionCode: Int, sdk: Int): String = JSONObject()
        .put("platform", "android").put("versionName", versionName).put("versionCode", versionCode)
        .put("sdk", sdk).put("bridge", BRIDGE_VERSION).toString()

    data class Media(
        val running: Boolean, val paused: Boolean, val source: String, val lang: String, val lastKhmer: String, val error: String,
        /** extra (not in bridge.ts v1, ignored by older pages): number of bookmarks waiting in mediaBookmarks() */
        val bookmarks: Int = 0,
        /** 3.6.1: idle | starting | listening | translating | paused | call | reconnecting | offline | waiting */
        val state: String = "",
        /** while waiting: when it continues (ms since 1970), 0 = unknown */
        val until: Long = 0,
        /** why the last session ended ("" = running or never ended) */
        val endReason: String = "",
    )

    /** MediaStatus. [source] in the app's terms ("media" | "mic") is mapped to bridge terms ("playback" | "microphone"). */
    fun media(m: Media): String = JSONObject()
        .put("running", m.running).put("paused", m.paused)
        .put("source", if (m.source == "mic" || m.source == "microphone") "microphone" else "playback")
        .put("lang", m.lang).put("lastKhmer", m.lastKhmer).put("error", m.error).put("bookmarks", m.bookmarks)
        // 3.6.1: what the session is really doing, so the page never shows "translating" while it is not
        .put("state", m.state).put("until", m.until).put("endReason", m.endReason).toString()

    fun auth(id: String, ok: Boolean, error: String): String = JSONObject().put("id", id).put("ok", ok).put("error", error).toString()

    fun empty(): String = "{}"

    /**
     * The REAL Android state, read at the moment of the call (3.3.2). Never contains a token, a key or text
     * the user said. [microphone]/[camera]/[notifications] are PermissionGate.State wire names
     * ("granted" | "not_asked" | "denied" | "blocked"); notifications is "not_needed" below Android 13.
     */
    /** 3.5.2: what the phone is and whether Live Media can run and keep running. Names and states only. */
    data class Device(
        val manufacturer: String, val brand: String, val model: String, val release: String, val sdk: Int,
        val versionName: String, val versionCode: Int, val webView: String,
        /** Android 10+ (always true where the app installs) */
        val captureSupported: Boolean,
        /** "" never asked in this app run | "asked" | "granted" | "denied" | "ended" (Android or the user stopped the sharing) */
        val consent: String,
        val captureActive: Boolean, val serviceRunning: Boolean,
        val batteryExempt: Boolean, val backgroundRestricted: Boolean, val notificationsOn: Boolean, val overlay: Boolean,
        /** the page's address matches the address this app is set to (otherwise the bridge answers nothing) */
        val originOk: Boolean,
    )

    fun device(d: Device): String {
        val family = com.chandyhack.khmerlive.core.DeviceFacts.family(d.manufacturer, d.brand)
        val risks = com.chandyhack.khmerlive.core.DeviceFacts.backgroundRisks(family, d.batteryExempt, d.backgroundRestricted, d.notificationsOn)
        return JSONObject()
            .put("bridge", BRIDGE_VERSION)
            .put("manufacturer", d.manufacturer).put("brand", d.brand).put("model", d.model).put("family", family)
            .put("release", d.release).put("sdk", d.sdk).put("versionName", d.versionName).put("versionCode", d.versionCode).put("webView", d.webView)
            .put("captureSupported", d.captureSupported).put("consent", d.consent).put("captureActive", d.captureActive).put("serviceRunning", d.serviceRunning)
            .put("batteryExempt", d.batteryExempt).put("backgroundRestricted", d.backgroundRestricted).put("notificationsOn", d.notificationsOn).put("overlay", d.overlay)
            .put("originOk", d.originOk).put("risks", org.json.JSONArray(risks)).toString()
    }

    data class Permissions(
        val microphone: String, val camera: String, val notifications: String, val overlay: Boolean,
        /** Android 12+ has a system-wide "microphone access" switch; apps cannot read its position */
        val micSwitchExists: Boolean,
        /** the phone's microphone is muted for every app (AudioManager.isMicrophoneMute) */
        val micMuted: Boolean,
        /** other apps' sound is being captured right now (the user accepted Android's capture dialog) */
        val captureActive: Boolean,
        val mediaService: Boolean, val meetingService: Boolean,
        val webView: String, val device: String, val sdk: Int, val multiWindow: Boolean,
        /** the last answer given to the page's own microphone/camera request: "" | "granted" | "refused_android" | "refused_origin" | "asking" */
        val lastWebRequest: String,
    )

    fun permissions(p: Permissions): String = JSONObject()
        .put("bridge", BRIDGE_VERSION)
        .put("microphone", p.microphone).put("camera", p.camera).put("notifications", p.notifications).put("overlay", p.overlay)
        .put("micSwitchExists", p.micSwitchExists).put("micMuted", p.micMuted)
        .put("captureActive", p.captureActive).put("mediaService", p.mediaService).put("meetingService", p.meetingService)
        .put("webView", p.webView).put("device", p.device).put("sdk", p.sdk).put("multiWindow", p.multiWindow)
        .put("lastWebRequest", p.lastWebRequest).toString()

    /**
     * Settings the web app may hand over with setSession / startMedia. Unknown keys and invalid values
     * are ignored (the native default stays). Spending can be set because the SERVER caps it
     * (CLAUDE.md rule 9: the phone can only ask; the default stays "free").
     */
    data class Settings(
        val spend: String? = null, val voice: String? = null, val uiLang: String? = null, val speed: Int? = null,
        val volume: Int? = null, val audioMode: String? = null, val pace: String? = null, val source: String? = null,
        val overlay: Boolean? = null, val overlaySubtitle: Boolean? = null, val detectTransitions: Boolean? = null,
        val skipMusic: Boolean? = null, val pauseOnUnplug: Boolean? = null, val voiceBoost: String? = null,
        /** 3.5: "standard" | "gemini" (Live media only; Standard is the default) */
        val engine: String? = null,
        /** 3.6: "auto" | "original" | "male" | "female" */
        val voiceMatch: String? = null,
        /** 3.7: translation style and personal dictionary (text, at most Glossary.KEEP_CHARS) */
        val register: String? = null,
        val glossary: String? = null,
        /** 3.9 output and floating subtitles (Live media) */
        val liveOutput: String? = null, val subWindow: Boolean? = null, val subDual: Boolean? = null, val subSize: String? = null,
        val subOpacity: Int? = null, val subBg: String? = null, val subLayout: String? = null, val subVisible: Boolean? = null,
        /** 4.2: provider order (ids of VoiceRouter.PROVIDERS, no repeats) and the Gemini presets chosen by listening ("" = owner default) */
        val voiceOrder: List<String>? = null, val geminiFemale: String? = null, val geminiMale: String? = null,
    )

    fun settings(json: String?): Settings {
        val j = try { JSONObject(json ?: "") } catch (_: Exception) { return Settings() }
        fun pick(key: String, allowed: Set<String>, alias: Map<String, String> = emptyMap()): String? =
            j.optString(key, "").let { alias[it] ?: it }.takeIf { it in allowed }
        fun bool(key: String): Boolean? = if (j.has(key) && j.opt(key) is Boolean) j.getBoolean(key) else null
        /** percent 70…150 given either as 0.7…1.5 or as 70…150 */
        fun percent(key: String, lo: Int, hi: Int): Int? {
            if (!j.has(key)) return null
            val d = j.optDouble(key, Double.NaN)
            if (d.isNaN()) return null
            val p = if (d <= 3.0) (d * 100).toInt() else d.toInt()
            return p.coerceIn(lo, hi)
        }
        return Settings(
            spend = pick("spend", setOf("free", "automatic", "premium")) ?: pick("spendingMode", setOf("free", "automatic", "premium")),
            voice = pick("voice", setOf("female", "male")),
            uiLang = pick("uiLang", setOf("km", "en")) ?: pick("lang", setOf("km", "en")),
            speed = percent("speed", 70, 150) ?: percent("rate", 70, 150),
            volume = percent("volume", 20, 200),
            audioMode = pick("audioMode", setOf("priority", "mixed", "only")),
            pace = pick("pace", setOf("fast", "balanced", "saver")),
            source = pick("source", setOf("media", "mic"), mapOf("playback" to "media", "microphone" to "mic")),
            overlay = bool("overlay") ?: bool("floating"),
            overlaySubtitle = bool("overlaySubtitle") ?: bool("subtitles"),
            detectTransitions = bool("detectTransitions"),
            skipMusic = bool("skipMusic"),
            pauseOnUnplug = bool("pauseOnUnplug"),
            voiceBoost = pick("voiceBoost", setOf("normal", "enhanced", "strong", "maximum")),
            engine = pick("engine", setOf("standard", "gemini")),
            voiceMatch = pick("voiceMatch", setOf("auto", "original", "male", "female")),
            register = pick("register", setOf("everyday", "formal", "casual", "literal"), mapOf("natural" to "everyday")),
            liveOutput = pick("liveOutput", com.chandyhack.khmerlive.core.Output.ALL),
            subWindow = bool("subWindow"), subDual = bool("subDual"), subVisible = bool("subVisible"),
            subSize = pick("subSize", setOf("s", "m", "l", "xl")),
            subOpacity = if (j.has("subOpacity") && j.opt("subOpacity") is Number) j.getInt("subOpacity").coerceIn(0, 100) else null,
            subBg = pick("subBg", setOf("dark", "light", "none")),
            subLayout = pick("subLayout", setOf("compact", "expanded")),
            glossary = if (j.has("glossary") && j.opt("glossary") is String) j.getString("glossary").take(com.chandyhack.khmerlive.core.Glossary.KEEP_CHARS) else null,
            voiceOrder = (j.opt("voiceOrder") as? JSONArray)?.let { a ->
                val ids = (0 until a.length()).map { a.opt(it) }
                // all-or-nothing: an unknown id or a repeat means the page sent something this app does not understand
                if (ids.size in 1..VOICE_IDS.size && ids.all { it is String && it in VOICE_IDS } && ids.distinct().size == ids.size) ids.map { it as String } else null
            },
            geminiFemale = preset(j, "geminiFemale"), geminiMale = preset(j, "geminiMale"),
        )
    }

    val VOICE_IDS = com.chandyhack.khmerlive.core.VoiceRouter.PROVIDERS.toSet()
    private val PRESET = Regex("^[A-Za-z]{2,24}$")

    /** a Gemini preset name, or "" to go back to the owner's default; anything else is ignored (null) */
    private fun preset(j: JSONObject, key: String): String? = (j.opt(key) as? String)?.takeIf { it.isEmpty() || PRESET.matches(it) }

    /** 4.2 bridge 9: previewVoice({id, provider, voice, text}) → validated, or null (then nothing is played and nothing answered). */
    data class PreviewRequest(val id: String, val provider: String, val voice: String, val text: String)

    fun previewRequest(json: String?): PreviewRequest? {
        val j = try { JSONObject(json ?: "") } catch (_: Exception) { return null }
        val id = j.optString("id", "")
        val provider = j.optString("provider", "")
        val voice = j.optString("voice", "")
        val text = (j.opt("text") as? String)?.trim().orEmpty()
        if (!Regex("^[A-Za-z0-9_-]{1,40}$").matches(id)) return null
        if (provider !in VOICE_IDS) return null
        if (voice != "female" && voice != "male" && !(provider == "gemini" && PRESET.matches(voice))) return null
        if (text.isEmpty() || text.length > 300) return null
        return PreviewRequest(id, provider, voice, text)
    }

    /**
     * 4.2 bridge 9: the answer to previewVoice, delivered as event "voicePreview". [voiceName] = who REALLY spoke (Azure voice
     * name, the Gemini preset from the server's X-KL-Voice header, or the phone engine's voice); "" when nothing played.
     * [cause] = a NetCause wire word, or "not_offered" (the server does not offer that voice now / no Khmer voice on the
     * phone), "busy" (Live media is running), "stopped" (stopVoicePreview), "failed" (playback); [untilMs] when it comes back.
     */
    fun voicePreview(id: String, ok: Boolean, provider: String, voiceName: String, cause: String? = null, untilMs: Long = 0): String {
        val o = JSONObject().put("id", id).put("ok", ok).put("provider", provider).put("voiceName", voiceName)
        if (!ok) o.put("error", JSONObject().put("cause", cause ?: "failed").apply { if (untilMs > 0) put("untilMs", untilMs) })
        return o.toString()
    }

    /** 4.2: mediaDiagnostics().voices — which provider speaks, the order, each provider's state, switches, the Azure resource. */
    fun voices(m: com.chandyhack.khmerlive.core.LiveMetrics, order: List<String>, now: Long = System.currentTimeMillis()): JSONObject {
        val r = m.voiceRouter
        val states = JSONArray()
        r?.statuses(now)?.forEach { s -> states.put(JSONObject().put("id", s.id).put("state", s.state.wire).put("untilMs", s.untilMs)) }
        return JSONObject().put("active", m.voiceEngine).put("activeName", m.voiceName)
            .put("order", JSONArray(r?.order() ?: order)).put("states", states)
            .put("switches", r?.switches ?: 0).put("azureRes", m.azureRes)
    }

    /**
     * 3.4: what the running (or last) live-media session really used and how fast it was. Service names and
     * numbers only — no key, no token, no heard or translated text. Times are medians of the last sentences, in ms;
     * null = not measured (no sentence yet, or a server older than 3.4 that does not report its own time).
     */
    /** 3.9: the output and subtitle settings, so the page can show them (settings only, no text) */
    data class SubtitleSettings(val output: String = "both", val window: Boolean = false, val dual: Boolean = false, val size: String = "m",
                                val opacity: Int = 75, val bg: String = "dark", val layout: String = "compact", val visible: Boolean = true)

    /** 4.1.1: battery facts as Android reports them */
    class Power(val ignoringOptimizations: Boolean = false, val powerSave: Boolean = false, val backgroundRestricted: Boolean = false, val standbyBucket: String = "")

    fun diagnostics(running: Boolean, volumeSetting: Int, boostSetting: String, channelSetting: String, paceSetting: String, matchSetting: String = "", m: com.chandyhack.khmerlive.core.LiveMetrics = com.chandyhack.khmerlive.core.LiveMetrics, lastEnd: String = "", subs: SubtitleSettings = SubtitleSettings(),
                    power: Power = Power(), appVersion: String = "", appCode: Int = 0, outages: String = "[]",
                    voiceOrder: List<String> = com.chandyhack.khmerlive.core.VoiceRouter.DEFAULT_ORDER): String {
        val l = m.latency.summary()
        fun n(v: Long?): Any = v ?: JSONObject.NULL
        fun r(d: Double): Double = Math.round(d * 10) / 10.0
        return JSONObject()
            .put("bridge", BRIDGE_VERSION).put("running", running).put("startedAt", m.startedAt)
            .put("sttProvider", m.sttProvider).put("translateProvider", m.translateProvider)
            .put("voiceEngine", m.voiceEngine).put("voiceName", m.voiceName).put("deviceTts", m.deviceTts).put("deviceDirect", m.deviceDirect)
            .put("serverVoices", m.serverVoices).put("fallback", m.fallback).put("lastVoiceError", m.lastVoiceError)
            .put("frameMs", m.frameMs).put("captureBufferMs", m.captureBufferMs).put("pace", m.pace.ifEmpty { paceSetting }).put("pauseMs", m.pauseMs)
            .put("sentences", l.sentences).put("samples", l.samples)
            .put("segmentMs", n(l.audioMs)).put("sttMs", n(l.sttMs)).put("sttProviderMs", n(l.sttProviderMs)).put("orderWaitMs", n(l.orderWaitMs))
            .put("translateMs", n(l.translateMs)).put("translateFirstMs", n(l.translateFirstMs)).put("translateProviderMs", n(l.translateProviderMs))
            .put("voiceFirstAudioMs", n(l.voiceMs)).put("queueMs", n(l.queueMs))
            .put("totalMs", n(l.totalMs)).put("totalWorstMs", n(l.totalWorstMs)).put("lastTotalMs", n(l.lastTotalMs))
            .put("volumePercent", volumeSetting).put("boost", boostSetting).put("boostDb", r(m.boostDb)).put("normDb", r(m.normDb)).put("limiterDb", r(m.limiterDb))
            .put("channel", channelSetting).put("route", m.route).put("mediaVolume", m.mediaVolume)
            // 3.5: engine facts. Tokens are Google's own number when it sends one; nothing here is a key, a token or text.
            .put("engine", m.engineSelected).put("engineActive", m.engineActive).put("engineFallback", m.engineFallback)
            .put("liveModel", m.live?.model ?: "").put("liveVoice", m.live?.voice ?: "").put("liveState", m.live?.state ?: "")
            .put("liveConnects", m.live?.connects ?: 0).put("liveReconnections", m.live?.reconnections ?: 0)
            .put("liveResumption", m.live?.resumption ?: "").put("liveLastClose", m.live?.lastClose ?: "")
            .put("liveDroppedMs", m.live?.droppedMs ?: 0).put("liveUsageCount", m.live?.reportedTokens?.takeIf { it >= 0 } ?: JSONObject.NULL)
            .put("liveSentSeconds", Math.round(m.live?.sentSeconds ?: 0.0))
            // 3.6.1: continuity. Reasons, times and counts only
            .put("liveRecoveries", m.live?.recoveries ?: 0).put("liveOutages", m.live?.outages ?: 0).put("liveFreshSessions", m.live?.freshSessions ?: 0)
            .put("liveLog", m.live?.log() ?: "")
            .put("sessionSeconds", if (m.startedAt > 0) ((if (running || m.endedAt == 0L) System.currentTimeMillis() else m.endedAt) - m.startedAt) / 1000 else 0)
            .put("interruptions", m.continuity.interruptions).put("recoveries", m.continuity.recoveries)
            .put("longestInterruptionMs", m.continuity.longestDownMs).put("interruptedNow", m.continuity.reason)
            .put("continuityLog", m.continuity.log()).put("endReason", m.endReason)
            .put("lastEnd", lastEnd)
            .put("liveFirstAudioMs", n(m.liveDelay.firstAudioMs.takeIf { it >= 0 })).put("liveDelayMs", n(m.liveDelay.median())).put("liveDelaySamples", m.liveDelay.samples())
            // 3.6: voice matching. Numbers and names only; the speaker number is temporary and means nothing outside the session.
            .put("voiceMatch", matchSetting).put("dubActive", com.chandyhack.khmerlive.core.DubReport.active(matchSetting, m))
            .put("dubVoice", com.chandyhack.khmerlive.core.DubReport.voice(matchSetting, m))
            .put("dubSpeaker", if (m.dubDecisions > 0) m.dubSpeaker else JSONObject.NULL).put("dubHeld", m.dubHeld).put("dubF0", m.dubF0)
            .put("dubSpeakers", if (m.dubDecisions > 0) m.dubSpeakers else JSONObject.NULL)
            .put("dubConfidence", m.dubConfidence ?: JSONObject.NULL).put("dubReason", m.dubReason).put("dubSwitches", m.dubSwitches).put("dubEvents", m.dubEvents())
            .put("dubAnalysisMs", m.dubAnalysisMedian() ?: JSONObject.NULL).put("dubSamples", m.dubAnalysisSamples())
            .put("dubTurnCuts", m.dubTurnCuts).put("dubExpr", m.dubExpr)
            // 3.9 output and floating subtitles. With Gemini Live, subtitles only mutes Google's voice: it is still produced (no allowance saved)
            .put("liveOutput", subs.output).put("subtitleWindowShown", m.subtitleWindow)
            .put("geminiVoiceMuted", m.engineActive == "gemini" && subs.output == "subtitles")
            .put("subtitles", JSONObject().put("output", subs.output).put("window", subs.window).put("dual", subs.dual).put("size", subs.size)
                .put("opacity", subs.opacity).put("bg", subs.bg).put("layout", subs.layout).put("visible", subs.visible))
            .put("capture", "internal audio (MediaProjection)").put("feedback", "own playback excluded from the capture (uid)")
            // 4.1.1: connection and continuity. Causes, statuses, provider names, versions and times only: no text, no key, no token
            .put("net", JSONObject().put("type", m.netType.ifEmpty { "unknown" }).put("validated", m.netValidated ?: JSONObject.NULL).put("metered", m.netMetered))
            .put("backend", JSONObject().put("reachable", m.backendReachable ?: JSONObject.NULL).put("pingMs", m.backendPingMs ?: JSONObject.NULL).put("checkedAt", m.backendCheckedAt))
            .put("downCause", m.downCause).put("lastTranslatedAt", m.lastTranslatedAt)
            .put("lastError", m.lastError?.let { e -> JSONObject().put("at", e.at).put("cause", e.cause).put("status", e.status).put("code", e.code).put("provider", e.provider) } ?: JSONObject.NULL)
            .put("probes", m.probes).put("fgs", m.fgs).put("consent", if (running && m.consent != "ended") "granted" else m.consent).put("lowPower", m.lowPower)
            .put("battery", JSONObject().put("ignoringOptimizations", power.ignoringOptimizations).put("powerSave", power.powerSave)
                .put("backgroundRestricted", power.backgroundRestricted).put("standbyBucket", power.standbyBucket))
            .put("appVersion", appVersion).put("appCode", appCode)
            .put("events", try { JSONArray(outages) } catch (_: Exception) { JSONArray() })
            .put("voices", voices(m, voiceOrder))
            .toString()
    }

    fun stringList(items: List<String>): String = JSONArray(items).toString()

    /** 3.9: transcript lines for the app's own page (bridge 8). khmer null = not translated (yet) or failed. */
    fun transcript(lines: List<com.chandyhack.khmerlive.core.SessionHistory.Entry>): String = JSONArray().also { a ->
        lines.forEach { e ->
            a.put(JSONObject().put("id", e.id).put("source", e.source).put("khmer", e.khmer ?: JSONObject.NULL)
                .put("lang", e.lang).put("at", e.at).put("failed", e.failed))
        }
    }.toString()
}
