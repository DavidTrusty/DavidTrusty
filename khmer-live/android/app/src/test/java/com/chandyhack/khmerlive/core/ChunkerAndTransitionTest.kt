package com.chandyhack.khmerlive.core

import org.junit.Assert.*
import org.junit.Test

class RecordingChunkerTest {
    private val out = ArrayList<ByteArray>()
    private fun chunker(pace: Pace = Pace.BALANCED) = RecordingChunker({ pace }) { out.add(it) }
    private fun RecordingChunker.feed(frames: List<ByteArray>) = frames.forEach { write(it) }
    private val speech = mapOf(300.0 to 0.2, 1200.0 to 0.1)
    private fun seconds(b: ByteArray) = b.size / 32000.0

    @Test fun cutsAtAPauseOnceLongEnough() {
        val c = chunker()
        c.feed(Signals.tones(30, speech)) // 3.0 s of sound (min is 2.5 s)
        assertTrue(out.isEmpty())
        c.feed(Signals.silence(3))        // 300 ms pause (3.4; was 400)
        assertEquals(1, out.size)
        assertEquals(3.3, seconds(out[0]), 0.001) // 3.4: cut after a 300 ms pause
        assertEquals(0, c.bufferedBytes)
    }

    @Test fun shortPhraseWaitsForALongPause() {
        val c = chunker()
        c.feed(Signals.tones(10, speech)) // 1 s: shorter than the minimum
        c.feed(Signals.silence(14))
        assertTrue("a 400 ms pause does not cut a 1 s recording", out.isEmpty())
        c.feed(Signals.silence(1))        // 1.5 s of silence: flush whatever there is
        assertEquals(1, out.size)
        assertEquals(2.5, seconds(out[0]), 0.001)
    }

    @Test fun silenceAndBlipsAreNeverSent() {
        val c = chunker()
        c.feed(Signals.silence(100))
        c.feed(Signals.tones(2, speech)); c.feed(Signals.silence(20)) // 200 ms of sound is not speech
        assertTrue(out.isEmpty())
        assertTrue("the buffer does not grow during silence", c.bufferedBytes < 32000 * 2)
    }

    @Test fun withoutPausesCutsAtTheQuietestPointNearThePaceLimit() {
        val c = chunker()
        // 6 s without a pause, but 100 ms much quieter at 5.2 s
        c.feed(Signals.tones(52, speech)); c.feed(Signals.tones(1, mapOf(300.0 to 0.02))); c.feed(Signals.tones(7, speech))
        assertEquals(1, out.size)
        assertEquals(5.25, seconds(out[0]), 0.051) // the middle of the quiet window
        assertEquals(0, out[0].size % 2)
        assertEquals(6 * 32000 - out[0].size, c.bufferedBytes) // the rest starts the next recording: nothing lost, nothing doubled
        // the remainder is sent after the next pause although it is short of 300 ms of *new* sound
        c.feed(Signals.tones(20, speech)); c.feed(Signals.silence(4))
        assertEquals(2, out.size)
        assertEquals(6.0 + 2.3, seconds(out[0]) + seconds(out[1]), 0.001)
    }

    @Test fun paceChangesTheLimits() {
        val c = chunker(Pace.FAST)
        c.feed(Signals.tones(45, speech))
        assertEquals(1, out.size); assertTrue(seconds(out[0]) <= 4.0)
        out.clear()
        val s = chunker(Pace.SAVER)
        s.feed(Signals.tones(85, speech)); assertTrue(out.isEmpty())
        s.feed(Signals.tones(10, speech)); assertEquals(1, out.size)
    }

    @Test fun stretchesWhenTheAllowanceRunsLow() {
        val c = chunker(); c.stretch = 2.0
        c.feed(Signals.tones(30, speech)); c.feed(Signals.silence(4))
        assertTrue("min is now 5 s", out.isEmpty())
        c.feed(Signals.tones(30, speech)); c.feed(Signals.silence(4))
        assertEquals(1, out.size)
        out.clear()
        val d = chunker(); d.stretch = 3.0
        d.feed(Signals.tones(170, speech)); assertTrue("max is now 18 s", out.isEmpty())
        d.feed(Signals.tones(15, speech)); assertEquals(1, out.size)
        val e = chunker(Pace.SAVER); e.stretch = 3.0; out.clear()
        e.feed(Signals.tones(251, speech)); assertEquals("never longer than 25 s", 1, out.size)
    }

    @Test fun keepTailForgetsThePreviousClip() {
        val c = chunker()
        c.feed(Signals.tones(20, speech))
        c.keepTail(8 * 3200)
        assertEquals(8 * 3200, c.bufferedBytes)
        c.feed(Signals.tones(20, speech)); c.feed(Signals.silence(4))
        assertEquals(1, out.size); assertEquals(3.1, seconds(out[0]), 0.001)
        c.feed(Signals.tones(20, speech)); c.reset(); assertEquals(0, c.bufferedBytes)
    }

    @Test fun quietMediaNeedsALowerThreshold() {
        // ducked playback is quieter than a microphone would deliver: the service uses a lower threshold for phone audio
        val quiet = mapOf(300.0 to 0.006)
        val mic = chunker(); mic.feed(Signals.tones(30, quiet)); mic.feed(Signals.silence(15)); assertTrue(out.isEmpty())
        val media = RecordingChunker({ Pace.BALANCED }, 0.002) { out.add(it) }
        media.feed(Signals.tones(30, quiet)); media.feed(Signals.silence(4)); assertEquals(1, out.size)
    }
}

class TransitionDetectorTest {
    private fun run(frames: List<ByteArray>, d: TransitionDetector = TransitionDetector()): List<Pair<Int, TransitionDetector.Transition>> =
        frames.mapIndexedNotNull { i, f -> d.feed(f)?.let { i to it } }

    private val clipA = Signals.voice(40, 120.0, seed = 1)
    private val musicB = Signals.tones(40, mapOf(2200.0 to 0.03, 3300.0 to 0.03, 5200.0 to 0.02))

    @Test fun pauseInsideOneVideoIsNotATransition() {
        // the same voice goes on after 0.3 s … 2 s of digital silence
        for (gap in listOf(3, 6, 12, 20)) {
            val t = run(Signals.voice(40, 120.0, 1) + Signals.silence(gap) + Signals.voice(40, 120.0, 2))
            assertTrue("gap of ${gap * 100} ms: $t", t.isEmpty())
        }
    }

    @Test fun continuousSpeechAndMusicAreNotTransitions() {
        assertTrue(run(Signals.voice(300, 180.0, 5)).isEmpty())
        assertTrue(run(Signals.tones(300, mapOf(440.0 to 0.2, 880.0 to 0.1, 1760.0 to 0.05))).isEmpty())
        assertTrue(run(Signals.noise(300, 0.1)).isEmpty())
        assertTrue(run(Signals.silence(300)).isEmpty())
    }

    @Test fun shortGapThenDifferentSoundIsATransition() {
        val t = run(clipA + Signals.silence(3) + musicB)
        assertEquals(1, t.size)
        assertEquals(TransitionDetector.Reason.GAP, t[0].second.reason)
        assertEquals(40 + 3 + 9, t[0].first)            // decided one second into the new clip
        assertEquals(1000, t[0].second.boundaryAgoMs)   // and it knows where the new clip began
    }

    @Test fun loudnessAloneIsNotEvidenceBecauseDuckingChangesIt() {
        // "Khmer priority" makes the captured video about 14 dB quieter while the Khmer voice speaks
        val t = run(Signals.voice(40, 120.0, 1, amp = 0.04) + Signals.silence(4) + Signals.voice(40, 120.0, 2, amp = 0.2))
        assertTrue("$t", t.isEmpty())
        val ducked = run(Signals.voice(40, 120.0, 1, amp = 0.2) + Signals.voice(40, 120.0, 2, amp = 0.04) + Signals.voice(40, 120.0, 3, amp = 0.2))
        assertTrue("$ducked", ducked.isEmpty())
    }

    @Test fun differentSpeakerAfterAGapIsATransition() {
        val t = run(Signals.voice(40, 110.0, 1, tilt = 0.55) + Signals.silence(4) + Signals.voice(40, 230.0, 2, tilt = 0.9))
        assertEquals("$t", 1, t.size); assertEquals(TransitionDetector.Reason.GAP, t[0].second.reason)
    }

    @Test fun longSilenceAlwaysStartsANewClip() {
        val t = run(clipA + Signals.silence(25) + Signals.voice(40, 120.0, 2))
        assertEquals(1, t.size)
        assertEquals(TransitionDetector.Reason.LONG, t[0].second.reason)
        assertEquals(40 + 25, t[0].first); assertEquals(100, t[0].second.boundaryAgoMs)
    }

    @Test fun hardCutWithoutSilenceIsATransition() {
        val t = run(Signals.voice(40, 120.0, 1, amp = 0.05) + Signals.tones(40, mapOf(2200.0 to 0.3, 3300.0 to 0.3, 5200.0 to 0.2)))
        assertEquals(1, t.size)
        assertEquals(TransitionDetector.Reason.ABRUPT, t[0].second.reason)
        assertTrue("noticed within 1.2 s of the cut: frame ${t[0].first}", t[0].first in 40..52)
    }

    @Test fun hardCutAtTheSameLevelIsLeftAlone() {
        // conservative on purpose: a change of spectrum alone (speech over music, a scene change) is not enough
        val a = Signals.tones(40, mapOf(300.0 to 0.2, 600.0 to 0.1))
        val b = Signals.tones(40, mapOf(2200.0 to 0.2, 3300.0 to 0.1), startSample = 40 * 1600)
        assertTrue(run(a + b).isEmpty())
    }

    @Test fun notTwiceWithinTheRefractoryTime() {
        val t = run(clipA + Signals.silence(3) + musicB.take(12) + Signals.silence(3) + Signals.voice(40, 120.0, 3))
        assertEquals(1, t.size)
    }

    @Test fun aClipThatJustStartedCannotBeJudged() {
        val t = run(Signals.voice(8, 120.0, 1) + Signals.silence(4) + musicB)
        assertTrue(t.isEmpty())
    }

    @Test fun resetForgetsEverything() {
        val d = TransitionDetector()
        run(clipA, d); d.reset()
        assertTrue(run(Signals.silence(3) + musicB, d).isEmpty())
    }
}
