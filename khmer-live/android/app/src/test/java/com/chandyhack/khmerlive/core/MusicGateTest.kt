package com.chandyhack.khmerlive.core

import org.junit.Assert.assertEquals
import org.junit.Test
import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

/** The music / silence gate on synthetic signals. Conservative: only plain music and silence are held back. */
class MusicGateTest {
    private val gate = MusicGate()

    /** Syllables (~4.5 per second, 120–200 ms each) of a harmonic voice, separated by short gaps, with word pauses. */
    private fun speech(seconds: Double, seed: Int = 3, amp: Double = 0.25): ByteArray {
        val rnd = Random(seed)
        val n = (seconds * 16000).toInt()
        val out = ByteArray(n * 2)
        var i = 0
        var phase = 0.0
        while (i < n) {
            val syl = (16000 * rnd.nextDouble(0.12, 0.2)).toInt()
            val f0 = rnd.nextDouble(110.0, 180.0)
            for (k in 0 until syl) {
                if (i >= n) break
                val env = sin(PI * k / syl) // rise and fall of a syllable
                phase += 2 * PI * f0 / 16000
                var v = 0.0; var a = 1.0
                for (h in 1..10) { v += a * sin(phase * h); a *= 0.7 }
                put(out, i++, amp * env * v / 3)
            }
            val gap = (16000 * (if (rnd.nextInt(5) == 0) rnd.nextDouble(0.15, 0.35) else rnd.nextDouble(0.03, 0.07))).toInt()
            i += gap // silence between syllables / words
        }
        return out
    }

    /** A sustained chord with slow vibrato: what background music often is. */
    private fun chord(seconds: Double, amp: Double = 0.2): ByteArray {
        val n = (seconds * 16000).toInt()
        val out = ByteArray(n * 2)
        for (i in 0 until n) {
            val t = i / 16000.0
            val vib = 1 + 0.003 * sin(2 * PI * 5 * t)
            val v = sin(2 * PI * 220 * vib * t) + 0.8 * sin(2 * PI * 277.2 * vib * t) + 0.6 * sin(2 * PI * 329.6 * vib * t) + 0.3 * sin(2 * PI * 440 * vib * t)
            put(out, i, amp * v / 2.7)
        }
        return out
    }

    private fun noise(seconds: Double, amp: Double): ByteArray {
        val rnd = Random(9)
        val n = (seconds * 16000).toInt()
        return ByteArray(n * 2).also { for (i in 0 until n) put(it, i, amp * rnd.nextDouble(-1.0, 1.0)) }
    }

    private fun mix(a: ByteArray, b: ByteArray): ByteArray {
        val out = ByteArray(minOf(a.size, b.size))
        for (i in 0 until out.size / 2) put(out, i, (Pcm.sample(a, i * 2).toShort() + Pcm.sample(b, i * 2).toShort()) / 32768.0)
        return out
    }

    private fun put(b: ByteArray, i: Int, v: Double) {
        val s = (v * 32767).toInt().coerceIn(-32768, 32767)
        b[i * 2] = s.toByte(); b[i * 2 + 1] = (s shr 8).toByte()
    }

    @Test fun silenceIsNotSent() = assertEquals(MusicGate.Verdict.SILENCE, gate.classify(ByteArray(16000 * 2 * 4)).verdict)

    @Test fun sustainedMusicIsNotSent() {
        val r = gate.classify(chord(5.0))
        assertEquals("$r", MusicGate.Verdict.MUSIC, r.verdict)
    }

    @Test fun speechIsSent() {
        for (seed in 1..5) {
            val r = gate.classify(speech(5.0, seed))
            assertEquals("seed $seed $r", MusicGate.Verdict.SEND, r.verdict)
        }
    }

    @Test fun speechOverMusicIsSent() {
        val r = gate.classify(mix(speech(5.0, amp = 0.3), chord(5.0, amp = 0.06)))
        assertEquals("$r", MusicGate.Verdict.SEND, r.verdict)
    }

    @Test fun noiseIsSentBecauseUnsure() {
        val r = gate.classify(noise(4.0, 0.1))
        assertEquals("$r", MusicGate.Verdict.SEND, r.verdict)
    }

    @Test fun shortRecordingsAreAlwaysSent() {
        assertEquals(MusicGate.Verdict.SEND, gate.classify(chord(1.5)).verdict)
    }
}
