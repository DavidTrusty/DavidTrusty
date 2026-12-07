package com.chandyhack.khmerlive.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.pow
import kotlin.math.sin

/**
 * 3.6 Smart Dubbing. SYNTHETIC signals only (voice-like pulse trains, tones, noise): they prove the arithmetic and
 * the stability rules, the same ones as app/src/core/speaker.test.ts. Not recordings of people; nothing about films.
 */
class SpeakerMatchTest {
    private var seed = 7
    private fun rnd(): Double { seed = (seed * 1103515245 + 12345) and 0x7fffffff; return seed / 2147483647.0 }

    private fun pcm(n: Int, f: (Int) -> Double): ByteArray {
        val out = ByteArray(n * 2)
        for (i in 0 until n) { val v = (f(i).coerceIn(-1.0, 1.0) * 32767).toInt(); out[i * 2] = v.toByte(); out[i * 2 + 1] = (v shr 8).toByte() }
        return out
    }
    private fun voice(hz: Double, seconds: Double, level: Double = 0.5, wander: Double = 2.0): ByteArray {
        var phase = 0.0
        return pcm((seconds * 16000).toInt()) { i ->
            val t = i / 16000.0
            val f = hz * 2.0.pow((wander * sin(2 * PI * 0.9 * t) + 0.6 * sin(2 * PI * 3.1 * t)) / 12)
            phase += 2 * PI * f / 16000
            var v = 0.0; var k = 1
            while (k <= 12 && k * f < 7500) { v += sin(k * phase) / k * (1 + 0.6 * cos(k * f / 700)); k++ }
            (v * 0.3 * (if (sin(2 * PI * 2.2 * t) > -0.55) 1 else 0) + (rnd() - 0.5) * 0.01) * level
        }
    }
    private fun tone(hz: Double, seconds: Int) = pcm(seconds * 16000) { 0.27 * sin(2 * PI * hz * it / 16000) }
    private fun noise(seconds: Int) = pcm(seconds * 16000) { (rnd() - 0.5) * 0.36 }

    @Test fun lowAndHighVoicesAreMeasuredAndClassedBySound() {
        val low = SpeakerAnalysis.analyze(voice(115.0, 3.0)); val high = SpeakerAnalysis.analyze(voice(215.0, 3.0))
        assertTrue(low.reliable); assertEquals("low", low.cls); assertTrue(abs(low.f0 - 115) < 8); assertTrue(low.confidence > 0.7)
        assertTrue(high.reliable); assertEquals("high", high.cls); assertTrue(abs(high.f0 - 215) < 14); assertTrue(high.confidence > 0.6)
        for (level in listOf(0.03, 0.2, 0.95)) assertEquals("low", SpeakerAnalysis.analyze(voice(120.0, 2.5, level)).cls)
        val between = SpeakerAnalysis.analyze(voice(165.0, 3.0))
        assertTrue(between.reliable); assertNull(between.cls); assertEquals("between", between.reason)
    }

    @Test fun musicTonesNoiseAndSilenceAreUncertain() {
        val t = SpeakerAnalysis.analyze(tone(220.0, 3)); assertFalse(t.reliable); assertEquals("steady_tone", t.reason)
        assertFalse(SpeakerAnalysis.analyze(noise(3)).reliable)
        val s = SpeakerAnalysis.analyze(ByteArray(96000)); assertFalse(s.reliable); assertEquals("too_short", s.reason)
        assertFalse(SpeakerAnalysis.analyze(voice(120.0, 0.2)).reliable)
        assertFalse(SpeakerAnalysis.analyze(ByteArray(0)).reliable)
    }

    private fun obs(f0: Double, conf: Double = 0.8) = SpeakerObs(100, 60, f0, 2.0, true, if (f0 < 150) "low" else if (f0 > 180) "high" else null, conf, if (f0 < 150 || f0 > 180) "" else "between")
    private fun unsure(reason: String = "unvoiced") = SpeakerObs(50, 3, 0.0, 0.0, false, null, 0.0, reason)

    @Test fun eachSpeakerKeepsTheirVoiceAndASecondSpeakerOfTheSameKindGetsAVariantOfTheSameVoice() {
        val t = SpeakerTracker("female")
        val a = t.observe(obs(110.0), 0); val b = t.observe(obs(220.0), 3000); val a2 = t.observe(obs(113.0), 6000); val b2 = t.observe(obs(214.0), 9000)
        assertEquals(listOf("male", 1, 0, true), listOf(a.gender, a.speaker, a.pitchPct, a.matched))
        assertEquals(listOf("female", 2, 0), listOf(b.gender, b.speaker, b.pitchPct))
        assertEquals(1, a2.speaker); assertEquals(2, b2.speaker)
        t.stats().let { assertEquals(2, it.speakers); assertEquals(3, it.switches); assertEquals(2, it.current) }

        val m = SpeakerTracker("female")
        val m1 = m.observe(obs(125.0), 0); val m2 = m.observe(obs(98.0), 3000); val m3 = m.observe(obs(146.0, 0.5), 6000); val back = m.observe(obs(124.0), 9000)
        assertEquals(listOf("male", "male", "male"), listOf(m1.gender, m2.gender, m3.gender))
        assertEquals(listOf(0, -6, 6), listOf(m1.pitchPct, m2.pitchPct, m3.pitchPct))
        assertEquals(3, setOf(m1.speaker, m2.speaker, m3.speaker).size)
        assertEquals(m1.speaker, back.speaker); assertEquals(0, back.pitchPct)
        assertEquals(0, SpeakerTracker("female", false).observe(obs(98.0), 0).pitchPct)
    }

    @Test fun uncertainRecordingsNeverChangeTheVoiceAndTheFallbackSaysSo() {
        val t = SpeakerTracker("female")
        t.observe(unsure("steady_tone"), 0).let { assertEquals("female", it.gender); assertFalse(it.matched); assertEquals(0, it.speaker); assertEquals("steady_tone", it.reason) }
        t.observe(obs(125.0), 1000)
        for (r in listOf("unvoiced", "scattered", "too_short", "steady_tone")) t.observe(unsure(r), 2000).let { assertEquals("male", it.gender); assertEquals(1, it.speaker); assertTrue(it.held) }
        assertEquals("male", t.observe(obs(160.0, 0.1), 3000).gender)
        assertEquals(0, t.stats().switches)
        t.observe(unsure(), 60_000).let { assertEquals("female", it.gender); assertFalse(it.matched) }
    }

    @Test fun aWeakHintMustBeHeardTwiceAndContrastDecidesTheMiddlePitch() {
        val t = SpeakerTracker("female")
        t.observe(obs(110.0), 0)
        t.observe(obs(190.0, 0.4), 2000).let { assertEquals("male", it.gender); assertTrue(it.held) }
        t.observe(obs(112.0), 4000).let { assertEquals("male", it.gender); assertFalse(it.held) }
        assertEquals("male", t.observe(obs(190.0, 0.4), 6000).gender)
        t.observe(obs(192.0, 0.4), 8000).let { assertEquals("female", it.gender); assertFalse(it.held); assertEquals(2, it.speaker) }
        assertEquals(1, t.stats().switches)

        val c = SpeakerTracker("female")
        c.observe(obs(172.0, 0.2), 0).let { assertFalse(it.matched); assertEquals("between", it.reason) }
        c.observe(obs(100.0), 1000)
        c.observe(obs(172.0, 0.2), 3000).let { assertEquals("female", it.gender); assertTrue(it.matched) }
        val u = SpeakerTracker("female"); u.observe(obs(230.0), 0)
        assertEquals("male", u.observe(obs(158.0, 0.15), 2000).gender)
    }

    @Test fun rapidClearTurnsAreFollowedAndThereAreNeverMoreThanSixSpeakers() {
        val t = SpeakerTracker("male")
        assertEquals(listOf("male", "female", "male", "female", "male", "female"), listOf(108.0, 225.0, 111.0, 221.0, 109.0, 228.0).mapIndexed { i, f -> t.observe(obs(f), i * 1500L).gender })
        assertEquals(2, t.stats().speakers)
        t.reset(); t.observe(unsure(), 20_000).let { assertEquals("male", it.gender); assertFalse(it.matched) }
        val many = SpeakerTracker("female"); for (i in 0 until 12) many.observe(obs(80.0 + i * 16), i * 1000L)
        assertTrue(many.stats().speakers <= 6)
    }

    @Test fun theChoiceDecidesWhetherAnythingIsAnalysed() {
        var mode = "auto"; var fixed = "female"
        val seen = ArrayList<Boolean>()
        val d = SmartDubbing({ mode }, { fixed }, { 0L }) { _, _, _, auto -> seen.add(auto) }
        assertEquals("male", d.decide(d.analyze(voice(110.0, 2.5))).gender)
        mode = "original" // the Standard engine cannot imitate a voice: Smart Dubbing
        d.decide(d.analyze(voice(215.0, 2.5))).let { assertEquals("female", it.gender); assertTrue(it.matched) }
        mode = "male"; assertNull(d.analyze(voice(215.0, 2.5))); d.decide(null).let { assertEquals("male", it.gender); assertFalse(it.matched); assertEquals("fixed", it.reason) }
        mode = "female"; assertEquals("female", d.decide(null).gender)
        mode = "nonsense"; fixed = "male"; assertEquals("male", d.decide(null).gender)
        assertEquals(listOf(true, true, false, false, false), seen)
    }
}
