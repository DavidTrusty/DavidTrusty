package com.chandyhack.khmerlive.core

/**
 * How a Live Media session waits without using battery for nothing. 4.1.1: nothing here ends a session any more.
 *  - Start or restart without an answer from the server: try again with doubling waits (1 s, 2 s, 4 s … at most
 *    [maxWaitMs]) for as long as the user lets it run. (Until 4.1.0 it gave up after 5 minutes, which ended sessions
 *    that met a provider outage or a server hiccup at Start, reported as "no internet".)
 *  - [lowPowerAfterMs] of continuous silence from the capture (nothing playing, or an app that does not allow
 *    capture): the processor's wake lock is given back and the capture waits for sound; it is taken again the
 *    moment sound returns. (Until 4.1.0 two hours of silence ended the session.)
 *  - While paused the capture thread does not spin: it waits [pausedWaitMs] at a time (and is woken at once by
 *    resume / stop).
 */
class IdlePolicy(
    val firstWaitMs: Long = 1_000,
    val maxWaitMs: Long = 30_000,
    val lowPowerAfterMs: Long = 15 * 60_000L,
    val pausedWaitMs: Long = 500,
) {
    /** Next wait before trying to start the session again; [previousWaitMs] = the last wait (0 before the first retry). Never "give up". */
    fun nextStartWait(previousWaitMs: Long): Long = if (previousWaitMs <= 0) firstWaitMs else minOf(maxWaitMs, previousWaitMs * 2)

    /** Is the capture in a long enough silence to wait for sound in low power? */
    fun lowPower(silentMs: Long): Boolean = silentMs >= lowPowerAfterMs
}
