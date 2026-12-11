package com.chandyhack.khmerlive.core

import com.chandyhack.khmerlive.web.BridgeJson
import org.junit.Assert.*
import org.junit.Test

/** 4.1 Prism Liquid Glass: the logic behind the native look (state chip, session time, waveform, subtitle look). */
class Prism41Test {
    @Test fun theChipShowsOnlyRealStates() {
        assertEquals(LiveLook.Look.STOPPED, LiveLook.of("IDLE", speaking = true)) // nothing active after the end
        assertEquals(LiveLook.Look.LISTENING, LiveLook.of("LISTENING", false))
        assertEquals(LiveLook.Look.TRANSLATING, LiveLook.of("TRANSLATING", false))
        assertEquals(LiveLook.Look.SPEAKING, LiveLook.of("TRANSLATING", true))
        assertEquals(LiveLook.Look.SPEAKING, LiveLook.of("LISTENING", true))
        // speaking never hides an interruption
        for (st in listOf("RECONNECTING", "OFFLINE", "WAITING", "PAUSED", "CALL", "STARTING")) assertNotEquals(LiveLook.Look.SPEAKING, LiveLook.of(st, true))
        assertEquals(LiveLook.Look.RECONNECTING, LiveLook.of("RECONNECTING", false))
        assertEquals(LiveLook.Look.WAITING, LiveLook.of("WAITING", false))
        assertEquals(LiveLook.Look.OFFLINE, LiveLook.of("OFFLINE", false))
        assertEquals(LiveLook.Look.STOPPED, LiveLook.of("SOMETHING_NEW", false))
    }

    @Test fun connectionLine() {
        assertEquals(LiveLook.Conn.NONE, LiveLook.connection("IDLE"))
        assertEquals(LiveLook.Conn.CONNECTING, LiveLook.connection("STARTING"))
        assertEquals(LiveLook.Conn.RECONNECTING, LiveLook.connection("RECONNECTING"))
        assertEquals(LiveLook.Conn.OFFLINE, LiveLook.connection("OFFLINE"))
        assertEquals(LiveLook.Conn.WAITING, LiveLook.connection("WAITING"))
        assertEquals(LiveLook.Conn.ONLINE, LiveLook.connection("LISTENING"))
    }

    @Test fun speakingHoldBridgesGapsBetweenWordsOnly() {
        val h = LiveLook.SpeakingHold(700)
        assertFalse("never sounding → never speaking", h.update(0f, 0))
        assertTrue(h.update(0.2f, 1_000))
        assertTrue("short gap", h.update(0f, 1_500))
        assertFalse("voice ended", h.update(0f, 1_800))
        assertTrue("phone's own voice (level unknown) counts as sounding", h.update(-1f, 2_000))
        h.reset(); assertFalse(h.update(0f, 2_100))
    }

    @Test fun sessionTimeFormatting() {
        assertEquals("0:00", SessionClock.format(0))
        assertEquals("0:00", SessionClock.format(-5_000))
        assertEquals("0:05", SessionClock.format(5_999))
        assertEquals("12:34", SessionClock.format(754_000))
        assertEquals("59:59", SessionClock.format(3_599_000))
        assertEquals("1:02:03", SessionClock.format(3_723_000))
        assertNull("no session → nothing shown", SessionClock.elapsed(false, 1_000, 5_000))
        assertNull("no start time → nothing shown", SessionClock.elapsed(true, 0, 5_000))
        assertEquals(4_000L, SessionClock.elapsed(true, 1_000, 5_000))
        assertEquals("clock went back → 0", 0L, SessionClock.elapsed(true, 9_000, 5_000))
    }

    @Test fun waveformRedrawsOnlyForNewLevelsAndTheDecay() {
        val m = WaveModel(18)
        assertTrue(m.flat)
        assertFalse("silence while flat: no redraw", m.push(0f))
        repeat(50) { assertFalse(m.push(0f)) }
        assertTrue("real level: redraw", m.push(0.3f))
        assertFalse(m.flat)
        // decay: zeros scroll in, each is a visible change until the line is flat again
        var redraws = 0
        repeat(30) { if (m.push(0f)) redraws++ }
        assertEquals("exactly one bar per sample until flat", 18, redraws)
        assertTrue(m.flat)
        assertFalse(m.push(0f))
    }

    @Test fun unknownLevelIsAStillMarkNotAFakePattern() {
        val m = WaveModel(18)
        assertTrue(m.push(-1f))
        assertTrue(m.unknown)
        assertTrue("no bars are invented", m.bars.all { it == 0f })
        repeat(20) { assertFalse("still: no redraw", m.push(-1f)) }
        assertTrue("back to measured silence → flat line", m.push(0f))
        assertTrue(m.flat)
        assertTrue(m.push(0.5f)); assertTrue(m.reset()); assertTrue(m.flat); assertFalse(m.reset())
    }

    @Test fun barScale() {
        assertEquals(0f, WaveModel.barOf(0f), 0f)
        assertEquals(0f, WaveModel.barOf(0.0004f), 0f)
        assertEquals(1f, WaveModel.barOf(1f), 1e-6f)
        assertEquals(0.05f, WaveModel.barOf(0.001f), 1e-6f) // -60 dB clamps to the minimum
    }

    @Test fun removeAnimationsMeansNoAnimation() {
        assertFalse(Motion.enabledFor(0f))
        assertTrue(Motion.enabledFor(0.5f)); assertTrue(Motion.enabledFor(1f))
        assertTrue("fade is at most 150 ms", Motion.FADE_MS <= 150)
        assertTrue("text is visible at once (fade starts above 0)", Motion.FADE_FROM > 0f)
    }

    @Test fun subtitleLookFromTheExistingOptions() {
        assertEquals(0, SubtitleLook.alpha(-10)); assertEquals(255, SubtitleLook.alpha(150))
        assertEquals(191, SubtitleLook.alpha(75)) // the default opacity gives the same alpha as before 4.1
        val dark = SubtitleLook.of("dark", 75, expanded = false)
        assertEquals(191, dark.background ushr 24)
        assertEquals(0x101827, dark.background and 0xFFFFFF) // Midnight
        assertEquals(0xF0F5FF, dark.text and 0xFFFFFF)
        val light = SubtitleLook.of("light", 100, expanded = true)
        assertEquals(0xFFF0F5FF.toInt(), light.background)
        assertEquals(0x101827, light.text and 0xFFFFFF)
        assertEquals(0, SubtitleLook.of("none", 80, false).background)
        assertTrue("expanded is roomier", light.padHDp > dark.padHDp && light.padTopDp > dark.padTopDp)
        assertEquals(26f, light.radiusDp, 0f)
        assertEquals("unknown background → dark", dark.background and 0xFFFFFF, SubtitleLook.of("x", 75, false).background and 0xFFFFFF)
    }

    @Test fun subtitleOptionsStayOptionalOnTheBridge() {
        val old = BridgeJson.settings("""{"voice":"female"}""")
        assertNull(old.subOpacity); assertNull(old.subLayout); assertNull(old.subDual); assertNull(old.subBg)
        val s = BridgeJson.settings("""{"subOpacity":140,"subLayout":"expanded","subDual":true,"subBg":"light"}""")
        assertEquals(100, s.subOpacity); assertEquals("expanded", s.subLayout); assertEquals(true, s.subDual); assertEquals("light", s.subBg)
        val bad = BridgeJson.settings("""{"subOpacity":"80","subLayout":"huge","subDual":"yes","subBg":"pink"}""")
        assertNull(bad.subOpacity); assertNull(bad.subLayout); assertNull(bad.subDual); assertNull(bad.subBg)
        assertEquals(0, BridgeJson.settings("""{"subOpacity":-5}""").subOpacity)
    }
}
