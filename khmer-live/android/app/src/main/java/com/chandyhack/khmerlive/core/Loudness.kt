package com.chandyhack.khmerlive.core

import kotlin.math.abs
import kotlin.math.pow
import kotlin.math.sqrt

/** "Khmer voice boost" (3.4): extra loudness for the translated voice only. The gain is limited, never clipped. */
enum class VoiceBoost(val db: Double) {
    NORMAL(0.0), ENHANCED(3.0), STRONG(6.0), MAXIMUM(9.0);

    /** With headphones the strongest step is held at +6 dB: the ear is next to the driver. */
    fun effective(headphones: Boolean): VoiceBoost = if (headphones && this == MAXIMUM) STRONG else this

    val key: String get() = name.lowercase()

    companion object { fun of(s: String?): VoiceBoost = entries.firstOrNull { it.name.equals(s, true) } ?: NORMAL }
}

/**
 * Loudness of the Khmer voice, for PCM16 mono that this app plays itself (3.4).
 *
 *  1. Normalisation: the speech level of the voice is measured (RMS of the voiced 5 ms blocks, averaged
 *     over the session) and brought to [targetRms], whatever level the voice engine delivers.
 *  2. The listener's volume (percent) and the boost (dB) are applied on top.
 *  3. A look-ahead peak limiter keeps every sample under [ceiling]: the gain is lowered one block
 *     before a peak and released slowly, so nothing clips and nothing is wave-shaped.
 * All gain changes are linear ramps over a block (no clicks).
 *
 * Streaming: [process] takes any amount of audio and returns what can be played; one block (5 ms)
 * stays inside for the look-ahead until [flush]. Not thread-safe: one player thread.
 */
class VoiceLeveler(
    rate: Int = 24000,
    private val targetRms: Double = 0.12,
    private val ceiling: Double = 0.89,
    private val maxNormGain: Double = 4.0,
    private val minNormGain: Double = 0.25,
) {
    private val block = rate / 200 // 5 ms
    private val releasePerBlock = 0.03 // about 170 ms from full reduction back to none

    private var carry = ShortArray(0)       // samples not yet filling a block
    private var held: ShortArray? = null    // the block waiting for its successor (look-ahead)
    private var heldPre = 1.0               // pre-gain decided for the held block
    private var lastPre = -1.0              // pre-gain at the end of the previous output block (-1 = none yet)
    private var lastLim = 1.0               // limiter gain at the end of the previous output block

    // speech level, measured on voiced blocks across sentences
    private var sumSq = 0.0
    private var voiced = 0L

    /**
     * 3.9: the speech level is measured separately for each synthetic voice (the male- and female-sounding Khmer
     * voices are not equally loud), so a change of voice in a dialogue does not change the perceived loudness.
     */
    private val perVoice = HashMap<String, Pair<Double, Long>>()
    private var voiceKey = ""
    fun useVoice(key: String) {
        if (key == voiceKey) return
        perVoice[voiceKey] = sumSq to voiced
        val (s, v) = perVoice[key] ?: (0.0 to 0L)
        sumSq = s; voiced = v; voiceKey = key; smoothNorm = -1.0
    }

    /** limiter reduction of the last output block in dB (0 = not limiting), for diagnostics */
    @Volatile var reductionDb: Double = 0.0
        private set
    /** the normalisation gain in use, in dB, for diagnostics */
    val normDb: Double get() = 20 * kotlin.math.log10(normGain())

    private fun normGain(): Double {
        if (voiced < 40) return 1.0 // less than 200 ms of speech measured: do not guess
        val rms = sqrt(sumSq / voiced)
        return (targetRms / rms).coerceIn(minNormGain, maxNormGain)
    }

    /**
     * The normalisation gain for the next block. A sentence starts at the measured gain; inside a sentence it
     * follows a new measurement by at most 2 % per 5 ms block, so the level never steps (first sentence of a
     * session, when the measurement only becomes available while it is already playing).
     */
    private var smoothNorm = -1.0
    private fun norm(): Double {
        val target = normGain()
        smoothNorm = if (smoothNorm < 0) target else smoothNorm + (target - smoothNorm).coerceIn(-0.02 * smoothNorm, 0.02 * smoothNorm)
        return smoothNorm
    }

    /** Measure a sentence before its first sample is played (complete audio, or the part that has arrived). */
    fun prime(pcm: ByteArray, len: Int = pcm.size) {
        var o = 0
        while (o + block * 2 <= len) { measure(pcm, o); o += block * 2 }
    }

    private fun measure(pcm: ByteArray, o: Int) {
        var s = 0.0
        for (i in 0 until block) { val v = Pcm.sample(pcm, o + i * 2).toShort() / 32768.0; s += v * v }
        val ms = s / block
        if (ms > 0.0004) { sumSq += ms; voiced++ } // louder than -34 dBFS: speech, not the pauses between words
        // forget slowly, so a change of voice is followed within some sentences
        if (voiced > 4000) { sumSq *= 0.5; voiced /= 2 }
    }

    /**
     * @param volume 1.0 = the normalised level
     * @param boostDb extra gain in dB
     * @param learn false when [prime] already measured this audio
     */
    fun process(pcm: ByteArray, len: Int, volume: Double, boostDb: Double, learn: Boolean = true): ByteArray {
        val n = len / 2
        val all = ShortArray(carry.size + n)
        System.arraycopy(carry, 0, all, 0, carry.size)
        for (i in 0 until n) all[carry.size + i] = Pcm.sample(pcm, i * 2).toShort()
        val blocks = all.size / block
        val out = java.io.ByteArrayOutputStream(maxOf(16, blocks * block * 2))
        for (b in 0 until blocks) {
            val cur = all.copyOfRange(b * block, (b + 1) * block)
            if (learn) {
                var s = 0.0
                for (v in cur) { val x = v / 32768.0; s += x * x }
                val ms = s / block
                if (ms > 0.0004) { sumSq += ms; voiced++ }
                if (voiced > 4000) { sumSq *= 0.5; voiced /= 2 }
            }
            val pre = norm() * volume.coerceIn(0.0, 4.0) * 10.0.pow(boostDb / 20)
            emit(cur, pre, out)
        }
        carry = all.copyOfRange(blocks * block, all.size)
        return out.toByteArray()
    }

    /** End of a sentence: the block kept for the look-ahead and the incomplete rest are played. */
    fun flush(volume: Double, boostDb: Double): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        if (carry.isNotEmpty()) {
            val pre = norm() * volume.coerceIn(0.0, 4.0) * 10.0.pow(boostDb / 20)
            emit(carry, pre, out); carry = ShortArray(0)
        }
        held?.let { write(it, heldPre, need(it, heldPre), out) }
        held = null
        return out.toByteArray()
    }

    /** Stop in the middle of a sentence (skip, pause): nothing of it is played later. */
    fun reset() { carry = ShortArray(0); held = null; lastPre = -1.0; lastLim = 1.0; reductionDb = 0.0; smoothNorm = -1.0 }

    /** the limiter gain a block needs with pre-gain [pre] */
    private fun need(b: ShortArray, pre: Double): Double {
        var peak = 0
        for (v in b) { val a = abs(v.toInt()); if (a > peak) peak = a }
        val p = peak / 32768.0 * pre
        return if (p > ceiling) ceiling / p else 1.0
    }

    private fun emit(cur: ShortArray, pre: Double, out: java.io.ByteArrayOutputStream) {
        val h = held
        // the successor is ramped from this block's pre-gain to its own: its need is taken at the larger of the two
        if (h != null) write(h, heldPre, minOf(need(h, heldPre), need(cur, maxOf(heldPre, pre))), out)
        held = cur; heldPre = pre
    }

    /**
     * Writes one block. Its limiter gain ramps from the previous block's end value to [limit]; both ends are
     * at or under what this block needs (the previous end value was computed with this block as its
     * look-ahead), so no sample of it can pass the ceiling.
     */
    private fun write(b: ShortArray, pre: Double, limit: Double, out: java.io.ByteArrayOutputStream) {
        val startPre = if (lastPre < 0) pre else lastPre
        // both ramps are linear and their product is largest somewhere inside the block: bound it with the larger pre-gain
        val own = need(b, maxOf(startPre, pre))
        val startLim = minOf(lastLim, own)
        val endLim = minOf(limit, own, startLim + releasePerBlock)
        val n = b.size
        for (i in 0 until n) {
            val t = (i + 1).toDouble() / n
            val g = (startPre + (pre - startPre) * t) * (startLim + (endLim - startLim) * t)
            val v = (b[i] * g).toInt().coerceIn(-32768, 32767) // the limiter keeps it inside; this is only a guard
            out.write(v and 0xff); out.write((v shr 8) and 0xff)
        }
        lastPre = pre; lastLim = endLim
        reductionDb = -20 * kotlin.math.log10(endLim.coerceAtLeast(1e-6))
    }
}
