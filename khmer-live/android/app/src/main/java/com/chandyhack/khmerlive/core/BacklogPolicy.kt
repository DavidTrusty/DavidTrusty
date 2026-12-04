package com.chandyhack.khmerlive.core

/**
 * What to do when the Khmer voice falls behind the video. 3.4 (Android): the voice speeds up later
 * (4 s instead of 2.5 s) and by at most 15 % instead of 30 %, because a hurried voice sounds unnatural;
 * the drop rule is unchanged:
 * past [softMs] of waiting speech the voice speeds up, by at most [maxBoost]; past [hardMs] the
 * audio of the oldest waiting sentences is dropped (their subtitles stay).
 */
class BacklogPolicy(val softMs: Long = 4000, val hardMs: Long = 14_000, val maxBoost: Double = 0.15) {
    /** Rough speaking time of Khmer text before the audio exists. */
    fun estimateMs(text: String, rate: Double): Long = (text.length * EST_MS_PER_CHAR / rate).toLong()

    /** Multiplier (1.0 … 1+maxBoost) applied on top of the user's speed. */
    fun boost(lagMs: Long): Double = 1 + minOf(maxBoost, maxOf(0.0, (lagMs - softMs) / 15_000.0))

    fun mustDrop(lagMs: Long): Boolean = lagMs > hardMs

    companion object { const val EST_MS_PER_CHAR = 65.0 }
}
