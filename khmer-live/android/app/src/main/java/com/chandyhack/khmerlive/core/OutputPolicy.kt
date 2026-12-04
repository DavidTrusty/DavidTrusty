package com.chandyhack.khmerlive.core

/**
 * What to do when the headphones go away or come back during a session.
 *
 *  - Headphones (Bluetooth A2DP / SCO / BLE headset, wired, USB headset — the caller passes the
 *    Android device types as [headphoneTypes]) disconnect while translating → PAUSE (the normal pause
 *    path), if the listener allows it ([pauseOnUnplug], default on). The Khmer voice would otherwise
 *    suddenly come out of the phone's loudspeaker.
 *  - They come back → RESUME only when this policy itself paused the session less than
 *    [resumeWindowMs] ago and [resumeOnReconnect] is on. A pause the listener made is never undone.
 *  - Android's "audio becoming noisy" broadcast arrives before the device list changes; it counts as
 *    a disconnect, and the later device callback does not pause a second time.
 * Pure: the service feeds it and carries out the answer.
 */
class OutputPolicy(
    private val headphoneTypes: Set<Int>,
    private val resumeWindowMs: Long = 120_000,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    enum class Action { NONE, PAUSE, RESUME }

    private var connected: Boolean? = null
    private var autoPausedAt: Long? = null

    fun isHeadphones(types: Collection<Int>): Boolean = types.any { it in headphoneTypes }

    /** Session start: remember what is connected now; nothing is decided. */
    @Synchronized fun start(outputTypes: Collection<Int>) { connected = isHeadphones(outputTypes); autoPausedAt = null }

    /**
     * The output devices changed (AudioDeviceCallback). [translating] = running and not paused;
     * [paused] = paused (by anyone).
     */
    @Synchronized
    fun onDevices(outputTypes: Collection<Int>, translating: Boolean, paused: Boolean, pauseOnUnplug: Boolean, resumeOnReconnect: Boolean): Action {
        val now = isHeadphones(outputTypes)
        val before = connected
        connected = now
        if (before == null || before == now) return Action.NONE
        return if (!now) unplugged(translating, pauseOnUnplug) else replugged(paused, resumeOnReconnect)
    }

    /** ACTION_AUDIO_BECOMING_NOISY: sound is about to move from headphones to the loudspeaker. */
    @Synchronized
    fun onNoisy(translating: Boolean, pauseOnUnplug: Boolean): Action {
        if (connected == false) return Action.NONE
        connected = false
        return unplugged(translating, pauseOnUnplug)
    }

    /** The listener paused or resumed by hand: an earlier automatic pause is no longer ours to undo. */
    @Synchronized fun onUserAction() { autoPausedAt = null }

    /** True while the session is paused because the headphones went away (for the message). */
    @Synchronized fun autoPaused(): Boolean = autoPausedAt != null

    private fun unplugged(translating: Boolean, pauseOnUnplug: Boolean): Action {
        if (!translating || !pauseOnUnplug) return Action.NONE
        autoPausedAt = clock()
        return Action.PAUSE
    }

    private fun replugged(paused: Boolean, resumeOnReconnect: Boolean): Action {
        val at = autoPausedAt ?: return Action.NONE
        autoPausedAt = null
        return if (paused && resumeOnReconnect && clock() - at <= resumeWindowMs) Action.RESUME else Action.NONE
    }
}
