package com.chandyhack.khmerlive.core

import kotlin.math.PI
import kotlin.math.sin
import kotlin.random.Random

/** Synthetic 16 kHz PCM16 test signals, 100 ms frames. */
object Signals {
    const val FRAME = 1600

    fun silence(frames: Int): List<ByteArray> = List(frames) { ByteArray(FRAME * 2) }

    /** Sum of sines (frequency Hz to amplitude 0..1), phase-continuous across frames. */
    fun tones(frames: Int, parts: Map<Double, Double>, startSample: Int = 0): List<ByteArray> = List(frames) { f ->
        val b = ByteArray(FRAME * 2)
        for (i in 0 until FRAME) {
            val n = startSample + f * FRAME + i
            var v = 0.0
            for ((hz, a) in parts) v += a * sin(2 * PI * hz * n / 16000.0)
            put(b, i, v)
        }
        b
    }

    /** A crude "voice": harmonics of a wandering pitch with syllable-like loudness changes. */
    fun voice(frames: Int, f0: Double, seed: Int, amp: Double = 0.2, tilt: Double = 0.7): List<ByteArray> {
        val rnd = Random(seed)
        var phase = 0.0
        var pitch = f0
        return List(frames) {
            val b = ByteArray(FRAME * 2)
            pitch = (pitch + rnd.nextDouble(-6.0, 6.0)).coerceIn(f0 * 0.85, f0 * 1.15)
            val loud = amp * (0.6 + 0.4 * rnd.nextDouble())
            for (i in 0 until FRAME) {
                phase += 2 * PI * pitch / 16000.0
                var v = 0.0
                var a = 1.0
                for (h in 1..12) { v += a * sin(phase * h); a *= tilt }
                put(b, i, loud * v / 3)
            }
            b
        }
    }

    /** 3.6: a voice-like pulse train at a speaking pitch (the same generator as SpeakerMatchTest). SYNTHETIC, not a person. */
    fun speaker(hz: Double, seconds: Double, level: Double = 0.5): ByteArray {
        val n = (seconds * 16000).toInt(); val out = ByteArray(n * 2); var phase = 0.0
        for (i in 0 until n) {
            val t = i / 16000.0
            val f = hz * Math.pow(2.0, (2.0 * sin(2 * PI * 0.9 * t) + 0.6 * sin(2 * PI * 3.1 * t)) / 12)
            phase += 2 * PI * f / 16000
            var v = 0.0; var k = 1
            while (k <= 12 && k * f < 7500) { v += sin(k * phase) / k * (1 + 0.6 * kotlin.math.cos(k * f / 700)); k++ }
            put(out, i, v * 0.3 * (if (sin(2 * PI * 2.2 * t) > -0.55) 1 else 0) * level)
        }
        return out
    }

    fun noise(frames: Int, amp: Double, seed: Int = 1): List<ByteArray> {
        val rnd = Random(seed)
        return List(frames) { ByteArray(FRAME * 2).also { b -> for (i in 0 until FRAME) put(b, i, amp * rnd.nextDouble(-1.0, 1.0)) } }
    }

    private fun put(b: ByteArray, i: Int, v: Double) {
        val s = (v * 32767).toInt().coerceIn(-32768, 32767)
        b[i * 2] = s.toByte(); b[i * 2 + 1] = (s shr 8).toByte()
    }

    fun join(frames: List<ByteArray>): ByteArray = ByteArray(frames.sumOf { it.size }).also { out -> var o = 0; for (f in frames) { f.copyInto(out, o); o += f.size } }
}
