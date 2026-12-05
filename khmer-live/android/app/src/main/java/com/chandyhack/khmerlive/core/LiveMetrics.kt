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
    /** "azure" | "device" | "" (subtitles only) — the engine speaking now */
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

    fun newSession(now: Long) {
        latency.reset(); startedAt = now
        sttProvider = ""; translateProvider = ""; voiceEngine = ""; voiceName = ""; fallback = ""; lastVoiceError = ""; serverVoices = ""
        deviceDirect = false; normDb = 0.0; limiterDb = 0.0
        engineActive = ""; engineFallback = ""; live = null; liveDelay.start(now)
    }
}
