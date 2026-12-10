package com.chandyhack.khmerlive.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 3.6.1: the interruption record and the silence rule. Pure JVM, simulated clock. */
class Continuity361Test {
    @Test fun eachInterruptionIsCountedOnceWithItsReasonAndDuration() {
        var now = 0L
        val c = Continuity { now }
        assertNull(c.up())
        assertTrue(c.down("no network")); assertFalse(c.down("no network")); assertFalse(c.down("free service limit"))
        now += 95_000
        assertEquals(95_000L, c.up()); assertEquals(1, c.interruptions); assertEquals(1, c.recoveries); assertEquals(95_000L, c.longestDownMs)
        assertTrue(c.log().contains("interrupted: no network")); assertTrue(c.log().contains("still interrupted: free service limit"))
        assertTrue(c.log().contains("recovered after 1 min 35 s"))
        repeat(20) { c.note("x$it") }
        assertEquals(Continuity.MAX, c.log().split(" | ").size)
    }

    @Test fun theLastEndIsStoredAsOneHarmlessLine() {
        val l = Continuity.endLine("screen_locked", 1_700_000_000_000, 5400)
        assertEquals(Triple("screen_locked", 1_700_000_000_000L, 5400L), Continuity.parseEnd(l))
        assertNull(Continuity.parseEnd("garbage")); assertEquals("a/b", Continuity.parseEnd(Continuity.endLine("a|b", 1, 2))!!.first)
    }

    @Test fun quietScenesAndPausedVideosDoNotEndTheSession() {
        val p = IdlePolicy()
        assertFalse(p.stopForSilence(15 * 60_000L)); assertFalse(p.stopForSilence(90 * 60_000L))
        assertTrue(p.stopForSilence(2 * 60 * 60_000L)) // two hours of nothing at all: only then, for the battery
    }
}
