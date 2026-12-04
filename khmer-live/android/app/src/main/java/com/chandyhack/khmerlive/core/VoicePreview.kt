package com.chandyhack.khmerlive.core

/**
 * "Test voice" on the live-media screen: which voice name the server's Azure configuration gives for
 * a gender, and the engines the server allows (in its order). The sample itself is a fixed Khmer
 * sentence from the resources. It goes through the same VoiceChain as a session: the server's
 * spending mode and free allowance apply, and when the natural voice is refused the phone's own voice
 * takes over with the usual message. Nothing here can choose a paid service.
 */
object VoicePreview {
    fun voiceName(info: SessionInfo, gender: String): String = if (gender == "male") info.voiceMale else info.voiceFemale

    /** The engines to build, in the server's order, of those this app knows. */
    fun engines(info: SessionInfo): List<String> = info.tts.filter { it == "azure" || it == "device" }.distinct()

    /** A simulated server has no real voice: the preview refuses instead of pretending. */
    fun allowed(info: SessionInfo): Boolean = !info.simulated
}
