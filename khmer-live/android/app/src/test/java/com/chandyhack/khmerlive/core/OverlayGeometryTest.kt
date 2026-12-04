package com.chandyhack.khmerlive.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class OverlayGeometryTest {
    private val ins = OverlayGeometry.Insets(0, 80, 0, 120)

    @Test fun snapsToTheNearerEdge() {
        assertEquals(10, OverlayGeometry.snap(300, 500, 200, 100, 1080, 2400, ins, 10).x)
        assertEquals(1080 - 10 - 200, OverlayGeometry.snap(700, 500, 200, 100, 1080, 2400, ins, 10).x)
    }

    @Test fun neverEntersTheBottomBandWherePlayersHaveTheirControls() {
        val p = OverlayGeometry.snap(500, 2300, 600, 200, 1080, 2400, ins, 10)
        assertTrue(p.y + 200 <= (2400 * (1 - OverlayGeometry.BOTTOM_BAND)).toInt())
    }

    @Test fun staysBelowTheStatusBar() = assertEquals(90, OverlayGeometry.snap(0, -50, 200, 100, 1080, 2400, ins, 10).y)

    @Test fun positionSurvivesRotation() {
        val p = OverlayGeometry.snap(900, 600, 200, 100, 1080, 2400, ins, 10)
        val (fx, fy) = OverlayGeometry.toFraction(p, 1080, 2400)
        // landscape: still at the right edge, still outside the bottom band, inside the screen
        val q = OverlayGeometry.fromFraction(fx, fy, 200, 100, 2400, 1080, OverlayGeometry.Insets(0, 60, 0, 0), 10)
        assertEquals(2400 - 10 - 200, q.x)
        assertTrue(q.y >= 70 && q.y + 100 <= (1080 * 0.78).toInt())
    }

    @Test fun tinyScreensDoNotCrash() {
        val p = OverlayGeometry.snap(0, 0, 500, 500, 300, 300, ins, 10)
        assertEquals(10, p.x); assertEquals(90, p.y)
    }
}
