package com.chandyhack.khmerlive.core

/**
 * Where the floating controller may sit. Pure geometry (pixels), unit-tested.
 *  - after a drag it snaps to the nearer left or right edge (with a margin);
 *  - it never covers the bottom band of the screen ([bottomBand], 22 %): video players put their
 *    seek bar and buttons there, and Shorts / TikTok / Reels their captions and like buttons;
 *  - it stays inside the safe area (status bar, navigation bar, cut-outs);
 *  - the position is remembered as fractions, so it survives rotation and folding.
 */
object OverlayGeometry {
    data class Insets(val left: Int = 0, val top: Int = 0, val right: Int = 0, val bottom: Int = 0)
    data class Pos(val x: Int, val y: Int)

    const val BOTTOM_BAND = 0.22

    fun snap(x: Int, y: Int, w: Int, h: Int, screenW: Int, screenH: Int, insets: Insets = Insets(), margin: Int = 0, bottomBand: Double = BOTTOM_BAND): Pos {
        val minX = insets.left + margin
        val maxX = maxOf(minX, screenW - insets.right - margin - w)
        val centre = x + w / 2
        val nx = if (centre < screenW / 2) minX else maxX
        return Pos(nx, clampY(y, h, screenH, insets, margin, bottomBand))
    }

    fun clampY(y: Int, h: Int, screenH: Int, insets: Insets = Insets(), margin: Int = 0, bottomBand: Double = BOTTOM_BAND): Int {
        val minY = insets.top + margin
        val limit = minOf(screenH - insets.bottom, (screenH * (1 - bottomBand)).toInt())
        val maxY = maxOf(minY, limit - h - margin)
        return y.coerceIn(minY, maxY)
    }

    /** Position → fractions of the screen (remembered between sessions and across rotations). */
    fun toFraction(p: Pos, screenW: Int, screenH: Int): Pair<Float, Float> =
        (if (screenW > 0) p.x.toFloat() / screenW else 0f) to (if (screenH > 0) p.y.toFloat() / screenH else 0f)

    /** Fractions → a valid, snapped position on the current screen. */
    fun fromFraction(fx: Float, fy: Float, w: Int, h: Int, screenW: Int, screenH: Int, insets: Insets = Insets(), margin: Int = 0): Pos =
        snap((fx * screenW).toInt(), (fy * screenH).toInt(), w, h, screenW, screenH, insets, margin)
}
