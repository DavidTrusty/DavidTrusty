package com.chandyhack.khmerlive.core

/**
 * What the running (or last) live-media session really used and how fast it was (3.4), for the
 * Diagnostics screen and the copyable report. Names of services and numbers only: never a key, a
 * token or a word of what was heard or translated. Kept after the session ends, until the next one.
 */
object LiveMetrics {
    val latency = LatencyTracker()

    /** 3.5.2: Android's screen-sharing consent in this app run: "" | asked | granted | denied | ended */
    @Volatile var consent = ""
    @Volatile var startedAt = 0L
    @Volatile var sttProvider = ""
    @Volatile var translateProvider = ""
    /** 4.2 Smart Voice Manager: the router of the running (or last) session, the Azure resource in use (its id/name, never a key) */
    @Volatile var voiceRouter: VoiceRouter? = null
    @Volatile var azureRes = ""
    /** "azure" | "gemini" | "device" | "" (subtitles only) — the provider that spoke the last sentence */
    @Volatile var voiceEngine = ""
    /** e.g. km-KH-SreymomNeural, or the phone engine's voice name */
    @Volatile var voiceName = ""
    /** the phone's text-to-speech engine package and voice ("" = not looked at) */
    @Volatile var deviceTts = ""
    /** true when the phone voice is played by its own app (old path): no normalisation or boost possible */
    @Volatile var deviceDirect = false
    /** engines the server allowed, in its order */
    @Volatile var serverVoices = ""
    /** why a better voice is not in use ("" = the first engine of the list is speaking) */
    @Volatile var fallback = ""
    @Volatile var lastVoiceError = ""
    @Volatile var captureBufferMs = 0
    @Volatile var frameMs = 100
    @Volatile var pace = ""
    @Volatile var pauseMs = 0
    @Volatile var volumePercent = 0
    @Volatile var boostAsked = ""
    @Volatile var boostDb = 0.0
    @Volatile var normDb = 0.0
    @Volatile var limiterDb = 0.0
    @Volatile var channel = ""
    @Volatile var route = ""
    @Volatile var mediaVolume = ""

    // ---- 3.5: the engine (Standard / Gemini Live) --------------------------------------------------
    /** what the user chose, and what really runs ("" = no session yet) */
    @Volatile var engineSelected = "standard"
    @Volatile var engineActive = ""
    /** why the session is not (or no longer) on the chosen engine ("" = it is) */
    @Volatile var engineFallback = ""
    @Volatile var live: LiveSession.Stats? = null
    val liveDelay = LiveDelay()

    // ---- 3.6.1: continuity of a long session ------------------------------------------------------------------
    val continuity = Continuity()
    /** why the last session ended: user | screen_locked | projection_ended | quota | silence | offline | error … ("" = still running / none) */
    @Volatile var endReason = ""
    @Volatile var endedAt = 0L

    // ---- 4.1.1: connectivity. Causes, statuses, provider names and times only ----------------------------------
    /** why the translation is interrupted right now ("" | offline | unreachable | server | provider | rate_limit | gemini) */
    @Volatile var downCause = ""
    /** when the last sentence was translated (ms, 0 = none in this session) */
    @Volatile var lastTranslatedAt = 0L
    class Failure(val at: Long, val cause: String, val status: Int, val code: String, val provider: String)
    @Volatile var lastError: Failure? = null
    /** recordings sent to test the service during interruptions (Standard), and Android's network facts */
    @Volatile var probes = 0
    @Volatile var netType = ""
    @Volatile var netValidated: Boolean? = null
    @Volatile var netMetered = false
    @Volatile var backendReachable: Boolean? = null
    @Volatile var backendPingMs: Long? = null
    @Volatile var backendCheckedAt = 0L
    /** the foreground service is running; the capture consent ("granted" | "ended" = Android ended the capture) */
    @Volatile var fgs = false
    /** 4.1.1: the wake lock is released during a long silence (low-power waiting) */
    @Volatile var lowPower = false
    /** persisted interruption events (set by the service from the settings; survives a restart of the app) */
    @Volatile var outages: OutageLog? = null

    fun failure(e: Throwable, cause: NetCause, now: Long = System.currentTimeMillis()) {
        val api = e as? ApiException
        lastError = Failure(now, cause.wire, api?.status ?: 0, OutageLog.clean(api?.code ?: e.javaClass.simpleName), sttProvider.ifEmpty { translateProvider })
    }

    // ---- 3.6: voice matching (Smart Dubbing). Memory only; speaker numbers are temporary -----------------
    @Volatile var dubDecisions = 0
    @Volatile var dubAuto = false
    @Volatile var dubMatched = false
    @Volatile var dubHeld = false
    @Volatile var dubGender = ""
    @Volatile var dubPitchPct = 0
    @Volatile var dubSpeaker = 0
    @Volatile var dubSpeakers = 0
    @Volatile var dubSwitches = 0
    /** 3.9: recordings cut at a detected change of speaker in this session */
    @Volatile var dubTurnCuts = 0
    /** 3.9: delivery of the last matched line: "" | raised | soft */
    @Volatile var dubExpr = ""
    /** 3.9: the floating subtitle window is on the screen */
    @Volatile var subtitleWindow = false
    @Volatile var dubF0 = 0
    @Volatile var dubConfidence: Double? = null
    @Volatile var dubReason = ""
    private val dubMs = ArrayList<Double>()
    private val dubLog = ArrayList<String>()

    @Synchronized fun dubDecision(style: VoiceStyle, stats: SpeakerTracker.Stats, analysisMs: Double, auto: Boolean, now: Long) {
        if (auto && style.matched && (dubDecisions == 0 || style.speaker != dubSpeaker)) {
            val t = java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(java.util.Date(now))
            dubLog.add("$t speaker ${style.speaker} ${style.gender}"); while (dubLog.size > 5) dubLog.removeAt(0)
        }
        if (auto) { dubMs.add(analysisMs); while (dubMs.size > 50) dubMs.removeAt(0) }
        dubDecisions++; dubAuto = auto; dubMatched = style.matched; dubHeld = style.held; dubGender = style.gender; dubPitchPct = style.pitchPct
        dubSpeaker = style.speaker; dubSpeakers = stats.speakers; dubSwitches = stats.switches; dubExpr = style.expr; dubF0 = if (auto) stats.lastF0 else 0
        dubConfidence = style.confidence; dubReason = style.reason
    }
    @Synchronized fun dubEvents(): String = dubLog.joinToString(" | ")
    @Synchronized fun dubAnalysisMedian(): Double? = if (dubMs.isEmpty()) null else dubMs.sorted()[dubMs.size / 2]
    @Synchronized fun dubAnalysisSamples(): Int = dubMs.size
    @Synchronized private fun dubReset() { dubMs.clear(); dubLog.clear(); dubDecisions = 0; dubAuto = false; dubMatched = false; dubHeld = false; dubGender = ""; dubPitchPct = 0; dubSpeaker = 0; dubSpeakers = 0; dubSwitches = 0; dubTurnCuts = 0; dubExpr = ""; dubF0 = 0; dubConfidence = null; dubReason = "" }

    fun newSession(now: Long) {
        dubReset()
        latency.reset(); startedAt = now
        voiceRouter = null; azureRes = ""
        sttProvider = ""; translateProvider = ""; voiceEngine = ""; voiceName = ""; fallback = ""; lastVoiceError = ""; serverVoices = ""
        deviceDirect = false; normDb = 0.0; limiterDb = 0.0
        engineActive = ""; engineFallback = ""; live = null; liveDelay.start(now)
        continuity.reset(); endReason = ""; endedAt = 0L
        downCause = ""; lastTranslatedAt = 0L; lastError = null; probes = 0; lowPower = false
    }
}

/** 3.6: plain statements about voice matching for Diagnostics. Never a guess: what was chosen, what really runs, and why not. */
object DubReport {
    private val reasons = mapOf("too_short" to "too little speech in the recording", "unvoiced" to "no clear voice (noise, effects, whisper)",
        "steady_tone" to "a held tone or music, not speech", "scattered" to "several pitches at once (overlapping voices or music)", "between" to "pitch between low and high")

    fun active(match: String, m: LiveMetrics): String {
        if (match != "auto" && match != "original") return "no — a fixed voice is chosen"
        if (m.engineActive == "gemini") {
            val l = m.live
            return if (l?.voiceMode == "replicate") "yes — done by Gemini Live itself (it imitates each speaker; this app cannot measure how well)"
            else if (l == null || l.voiceMode.isEmpty()) "not started yet"
            else "no — Gemini Live is using one preset voice" + (if (l.voiceNote.isNotEmpty()) " (${l.voiceNote})" else "")
        }
        if (m.dubDecisions == 0) return "not started yet"
        if (m.voiceEngine == "device") return "no — the voice in use (${m.voiceEngine}) has only one Khmer voice: fixed voice. Smart Dubbing needs a voice with male and female choices (Azure or Gemini)"
        if (!m.dubMatched) return "fallback voice for now — " + (reasons[m.dubReason] ?: m.dubReason.ifEmpty { "no clear speaker yet" })
        return if (match == "original") "yes — Smart Dubbing (the Standard engine cannot imitate a voice; it chooses between the two Khmer voices)" else "yes — chosen from the pitch of the original speaker"
    }

    /** Starts with "male" / "female" when the Standard engine chose by gender, so the screen can show it. */
    fun voice(match: String, m: LiveMetrics): String {
        if (m.engineActive == "gemini") {
            val l = m.live ?: return ""
            return if (l.voiceMode == "replicate") "imitated from each speaker by Gemini Live"
            else if (l.voice.isNotEmpty()) "preset \"${l.voice}\"" + (if (l.voiceGender.isNotEmpty()) " (${l.voiceGender}, as set by the owner)" else "") else ""
        }
        if (m.dubDecisions == 0) return ""
        val name = if (m.voiceEngine == "azure" || m.voiceEngine == "gemini") m.voiceName else if (m.voiceEngine == "device") "the phone's own voice (one voice)" else m.voiceEngine
        return "${m.dubGender}-sounding Khmer voice" + (if (name.isNotEmpty()) " · $name" else "")
    }
}
