package com.chandyhack.khmerlive.core

/**
 * Audio focus changes → what the translation does (FocusController delegates here).
 *
 *  - LOSS_TRANSIENT (a navigation prompt, a voice assistant…): hold the Khmer voice; it continues
 *    when focus comes back (GAIN). Subtitles keep coming meanwhile.
 *  - LOSS_TRANSIENT_CAN_DUCK: nothing — Android lowers our voice itself.
 *  - LOSS: another app took focus for good. With the microphone source that pauses the session and
 *    the listener resumes it. With the phone-audio source the app that takes focus is almost always
 *    the video being translated (players request focus whenever they start or resume), so pausing
 *    there would stop the translation exactly when it is needed: the voice hold is released and the
 *    next sentence asks for "may duck" focus again.
 *  - Focus given up by us while the voice is held → the hold ends (no GAIN would ever come).
 */
class FocusPolicy(private val pauseSessionOnLoss: () -> Boolean) {
    enum class Change { GAIN, LOSS_TRANSIENT, LOSS_TRANSIENT_CAN_DUCK, LOSS }
    enum class Action { NONE, HOLD_VOICE, RELEASE_VOICE, PAUSE_SESSION }

    private var voiceHeld = false

    @Synchronized
    fun on(change: Change): List<Action> = when (change) {
        Change.LOSS_TRANSIENT -> if (voiceHeld) emptyList() else { voiceHeld = true; listOf(Action.HOLD_VOICE) }
        Change.GAIN -> release()
        Change.LOSS_TRANSIENT_CAN_DUCK -> emptyList()
        Change.LOSS -> release() + if (pauseSessionOnLoss()) listOf(Action.PAUSE_SESSION) else emptyList()
    }

    /** We abandoned focus ourselves (voice finished, pause, stop). */
    @Synchronized fun onAbandoned(): List<Action> = release()

    @Synchronized fun voiceHeld(): Boolean = voiceHeld

    private fun release(): List<Action> = if (voiceHeld) { voiceHeld = false; listOf(Action.RELEASE_VOICE) } else emptyList()
}
