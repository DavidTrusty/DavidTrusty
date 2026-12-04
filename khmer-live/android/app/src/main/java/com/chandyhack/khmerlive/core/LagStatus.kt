package com.chandyhack.khmerlive.core

/**
 * How far the Khmer voice is behind what was heard ([Pipeline.speechLagMs]: estimated speech that
 * has not been spoken yet). OK up to [BEHIND_MS]; BEHIND above it; FAR_BEHIND above [FAR_MS], where
 * the floating controller offers "catch up" (drops the waiting audio, never the subtitles).
 * Pure: the screens only draw what this returns.
 */
object LagStatus {
    enum class Level { OK, BEHIND, FAR_BEHIND }

    const val BEHIND_MS = 4_000L
    const val FAR_MS = 10_000L

    fun of(lagMs: Long): Level = when {
        lagMs > FAR_MS -> Level.FAR_BEHIND
        lagMs > BEHIND_MS -> Level.BEHIND
        else -> Level.OK
    }

    /** Whole seconds for the badge ("+6 s"), or 0 when nothing needs to be shown (level OK). */
    fun badgeSeconds(lagMs: Long): Int = if (of(lagMs) == Level.OK) 0 else ((lagMs + 500) / 1000).toInt()

    /**
     * The value kept in the shared state: rounded to whole seconds when shown, 0 when OK — so the
     * screens are only redrawn when the badge actually changes.
     */
    fun published(lagMs: Long): Long = badgeSeconds(lagMs) * 1000L

    /** "Catch up" makes sense only when far behind. */
    fun offerCatchUp(lagMs: Long): Boolean = of(lagMs) == Level.FAR_BEHIND
}
