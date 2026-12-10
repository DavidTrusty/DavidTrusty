package com.chandyhack.khmerlive.core

/**
 * When a session gives up instead of using battery for nothing.
 *  - Start without a connection: retry with doubling waits (1 s, 2 s, 4 s … at most [maxWaitMs]) for
 *    [offlineBudgetMs] in total, then stop with a clear message.
 *  - [quietStopMs] of continuous silence from the capture (nothing playing, or an app that does not
 *    allow capture) → stop capturing, with a notification that says why.
 *  - While paused the capture thread does not spin: it waits [pausedWaitMs] at a time (and is woken
 *    at once by resume / stop).
 */
class IdlePolicy(
    val offlineBudgetMs: Long = 5 * 60_000L,
    val firstWaitMs: Long = 1_000,
    val maxWaitMs: Long = 30_000,
    /** 3.6.1: was 15 minutes, which ended films with long quiet scenes or a paused video. Two hours of
     *  continuous silence means nothing is playing at all; only then is the capture stopped for the battery. */
    val quietStopMs: Long = 2 * 60 * 60_000L,
    val pausedWaitMs: Long = 500,
) {
    /**
     * Next wait before trying to start the session again, or null to give up. [elapsedMs] = time
     * since the first attempt, [previousWaitMs] = the last wait (0 before the first retry).
     * The waits never carry the total past [offlineBudgetMs].
     */
    fun nextStartWait(elapsedMs: Long, previousWaitMs: Long): Long? {
        val left = offlineBudgetMs - elapsedMs
        if (left <= 0) return null
        val next = if (previousWaitMs <= 0) firstWaitMs else minOf(maxWaitMs, previousWaitMs * 2)
        return minOf(next, left)
    }

    fun stopForSilence(silentMs: Long): Boolean = silentMs >= quietStopMs
}
