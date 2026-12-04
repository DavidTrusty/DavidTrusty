package com.chandyhack.khmerlive.core

/**
 * Decides when to tell the user that nothing is being heard. Playback capture delivers digital
 * silence both when nothing plays and when the playing app does not allow capture (or its audio is
 * protected); the two cannot be told apart from the audio. The only extra, official signal is
 * AudioManager.isMusicActive(): something is playing on the media stream, yet we receive silence.
 */
class SilenceWatch(
    private val silenceRms: Double = 0.0008,
    /** silence while media is reported active for this long → the app probably blocks capture */
    private val blockedAfterMs: Long = 20_000,
    /** silence for this long, whatever plays → a gentle "I hear nothing" */
    private val quietAfterMs: Long = 90_000,
) {
    enum class Hint { NONE, QUIET, BLOCKED }

    private var silentMs = 0L
    private var silentWhileActiveMs = 0L

    fun reset() { silentMs = 0; silentWhileActiveMs = 0 }

    /** Continuous silence so far, in ms (IdlePolicy stops the capture after a long stretch). */
    fun silentMs(): Long = silentMs

    fun feed(rms: Double, mediaActive: Boolean, frameMs: Int = 100): Hint {
        if (rms >= silenceRms) { reset(); return Hint.NONE }
        silentMs += frameMs
        if (mediaActive) silentWhileActiveMs += frameMs else silentWhileActiveMs = 0
        return when {
            silentWhileActiveMs >= blockedAfterMs -> Hint.BLOCKED
            silentMs >= quietAfterMs -> Hint.QUIET
            else -> Hint.NONE
        }
    }
}
