package com.chandyhack.khmerlive.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.log10

/**
 * 3.9 Smart Dubbing 2.0. SYNTHETIC voice-like signals only (Signals.speaker): they prove the arithmetic and the rules,
 * the same ones as app/src/core/speaker.test.ts and phpProviders.test.ts. Nothing here says how well it works on films.
 */
class Dubbing39Test {
    private fun obs(f0: Double, conf: Double = 0.8, level: Double = -20.0, reliable: Boolean = true) =
        if (reliable) SpeakerObs(100, 60, f0, 2.0, true, if (f0 < 150) "low" else if (f0 > 180) "high" else null, conf, if (f0 < 150 || f0 > 180) "" else "between", level)
        else SpeakerObs(50, 3, 0.0, 0.0, false, null, 0.0, "unvoiced", level)

    @Test fun aLowVoiceAnsweredByAHighVoiceIsATurnTheSameVoiceIsNot() {
        assertTrue(Turns.changed(SpeakerAnalysis.analyze(Signals.speaker(110.0, 1.5)), SpeakerAnalysis.analyze(Signals.speaker(230.0, 1.0))))
        assertTrue(Turns.changed(SpeakerAnalysis.analyze(Signals.speaker(220.0, 1.5)), SpeakerAnalysis.analyze(Signals.speaker(120.0, 1.0))))
        assertFalse(Turns.changed(SpeakerAnalysis.analyze(Signals.speaker(120.0, 1.5)), SpeakerAnalysis.analyze(Signals.speaker(126.0, 1.0))))
        assertFalse(Turns.changed(obs(110.0), obs(0.0, reliable = false)))
        assertTrue(Turns.changed(obs(200.0), obs(270.0)))
        assertFalse(Turns.changed(obs(200.0), obs(215.0)))
    }

    @Test fun afterATurnTheVoiceSwitchesAtOnce() {
        val a = SpeakerTracker("female"); a.observe(obs(110.0, 0.9), 0)
        assertEquals("male", a.observe(obs(230.0, 0.38), 1000).gender) // 3.6: an unclear change waits for a second recording
        val b = SpeakerTracker("female"); b.observe(obs(110.0, 0.9), 0)
        val v = b.observe(obs(230.0, 0.38), 1000, turn = true)
        assertEquals("female", v.gender); assertFalse(v.held)
    }

    @Test fun turnCutsAreCappedPerMinute() {
        val t = TurnBudget(2)
        assertEquals(listOf(true, true, false, true), listOf(t.take(0), t.take(1000), t.take(2000), t.take(61_000)))
    }

    @Test fun raisedAndSoftAreJudgedAgainstTheScene() {
        val t = SpeakerTracker("female")
        assertEquals("", t.observe(obs(120.0, 0.9, -30.0), 0).expr)
        assertEquals("", t.observe(obs(120.0, 0.9, -29.0), 1).expr)
        assertEquals("raised", t.observe(obs(120.0, 0.9, -21.0), 2).expr)
        val w = SpeakerTracker("female"); w.observe(obs(120.0, 0.9, -20.0), 0)
        assertEquals("soft", w.observe(obs(0.0, level = -32.0, reliable = false), 1).expr) // a whisper has no pitch but is soft
        assertEquals(4 to 1.06, Turns.prosody("raised")); assertEquals(-3 to 0.94, Turns.prosody("soft")); assertEquals(0 to 1.0, Turns.prosody(""))
    }

    @Test fun ssmlCarriesTheSmallProsodyChangeAndStaysInRange() {
        val s = Ssml.khmer("សួស្តី", "km-KH-PisethNeural", 1.0, 6, "raised")
        assertTrue(s, s.contains("pitch=\"+10%\"") && s.contains("rate=\"+6%\""))
        assertTrue(Ssml.khmer("x", "v", 1.0, 0, "").contains("rate=\"+0%\""))
        assertTrue(Ssml.khmer("x", "v", 1.0, 12, "raised").contains("pitch=\"+12%\"")) // clamped
    }

    private fun feed(ch: RecordingChunker, pcm: ByteArray) { var o = 0; while (o < pcm.size) { val n = minOf(3200, pcm.size - o); ch.write(pcm.copyOfRange(o, o + n)); o += n } }
    private fun dialogue(second: Double) = Signals.join(listOf(Signals.speaker(110.0, 2.0), ByteArray(9600), Signals.speaker(second, 2.0), ByteArray(22400)))

    @Test fun theChunkerCutsAtAChangeOfSpeakerOnlyWhenAsked() {
        fun run(check: ((ByteArray, ByteArray) -> Boolean)?, second: Double): List<Boolean> {
            val turns = ArrayList<Boolean>()
            var ref: RecordingChunker? = null
            val ch = RecordingChunker({ Pace.BALANCED }, 0.008, check) { turns.add(ref!!.startsNewTurn) }
            ref = ch
            feed(ch, dialogue(second))
            return turns
        }
        val judge: (ByteArray, ByteArray) -> Boolean = { a, b -> Turns.changed(SpeakerAnalysis.analyze(a), SpeakerAnalysis.analyze(b)) }
        assertEquals(listOf(false, true), run(judge, 230.0))
        assertEquals(listOf(false), run(null, 230.0))       // off (fixed voice, Gemini, meetings): unchanged 3.8 cutting
        assertEquals(listOf(false), run(judge, 115.0))      // the same voice after a short gap: no cut
    }

    @Test fun switchingBetweenTwoVoicesKeepsTheLoudness() {
        fun speech(level: Double) = Signals.speaker(150.0, 2.0, level).let { s -> // 16 kHz test signal used as 24 kHz voice audio
            s
        }
        fun play(l: VoiceLeveler, pcm: ByteArray): ByteArray {
            val out = java.io.ByteArrayOutputStream(); l.prime(pcm)
            var o = 0; while (o < pcm.size) { val n = minOf(4800, pcm.size - o); out.write(l.process(pcm.copyOfRange(o, o + n), n, 1.0, 0.0, learn = false)); o += n }
            out.write(l.flush(1.0, 0.0)); l.reset(); return out.toByteArray()
        }
        fun db(x: Double) = 20 * log10(x)
        fun session(perVoice: Boolean): Double {
            val l = VoiceLeveler()
            var a = 0.0
            repeat(4) { if (perVoice) l.useVoice("male"); a = Pcm.rms(play(l, speech(0.12))) }
            if (perVoice) l.useVoice("female")
            val b = Pcm.rms(play(l, speech(0.7)))
            return kotlin.math.abs(db(b) - db(a))
        }
        val shared = session(false); val separate = session(true)
        assertTrue("per-voice level within 1 dB at the switch (was $separate dB)", separate < 1.0)
        assertTrue("and better than one shared measurement ($shared dB)", separate < shared)
    }
}
