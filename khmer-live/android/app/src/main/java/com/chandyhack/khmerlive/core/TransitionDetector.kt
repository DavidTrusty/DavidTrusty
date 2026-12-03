package com.chandyhack.khmerlive.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.log10
import kotlin.math.sin
import kotlin.math.sqrt

/**
 * Notices, from the captured audio alone, that the listener moved to another clip (scrolling
 * Shorts / TikTok / Reels), so the Khmer voice does not keep talking about the previous one.
 * Nothing else is looked at: no notifications, no screen content, no accessibility data.
 *
 * Every 100 ms frame is reduced to its level (dB) and a coarse spectral shape (8 bands, each in dB
 * relative to the frame's mean, floored 40 dB under its strongest band — so loudness does not matter). A transition is reported when:
 *
 *  GAP    the audio stopped (digital silence, as playback capture delivers when a player stops)
 *         for at least [Config.gapMinMs], and the first second after it has a clearly different
 *         spectral shape than the seconds before it. A pause inside one video resumes with the same
 *         voice/music, so it does not match. Loudness alone is ignored: ducking changes it.
 *  LONG   the silence lasted [Config.gapAlwaysMs] or more. Whatever plays next, the old context is stale.
 *  ABRUPT no silence at all, but the last 0.6 s differs strongly in shape AND level from the 2.4 s
 *         before, for three frames in a row (a hard cut between two clips).
 *
 * It is deliberately conservative: a missed transition only means one late sentence, a false one
 * loses a sentence. Thresholds were chosen on synthetic signals and have NOT been tuned on real
 * apps — see docs/ANDROID_APP.md.
 */
class TransitionDetector(private val cfg: Config = Config()) {
    class Config(
        val silenceRms: Double = 0.0008,
        val gapMinMs: Int = 250,
        val gapAlwaysMs: Int = 2500,
        val postFrames: Int = 10,
        val preMinFrames: Int = 15,
        val preMaxFrames: Int = 30,
        val gapShapeDb: Double = 6.0,
        val abruptShapeDb: Double = 10.0,
        val abruptLevelDb: Double = 6.0,
        val abruptShortFrames: Int = 6,
        val abruptHoldFrames: Int = 3,
        val refractoryMs: Int = 2500,
    )

    enum class Reason { GAP, LONG, ABRUPT }
    /** [boundaryAgoMs]: how long before the end of the frame just fed the new clip began. */
    data class Transition(val reason: Reason, val boundaryAgoMs: Int)

    private class Frame(val bands: DoubleArray, val db: Double)

    private val history = ArrayDeque<Frame>()   // sounding frames of the current clip
    private var post: ArrayList<Frame>? = null  // frames after a gap, while deciding
    private var postElapsed = 0
    private var gapMs = 0
    private var hold = 0
    private var sinceLastMs = 1_000_000

    fun reset() { history.clear(); post = null; postElapsed = 0; gapMs = 0; hold = 0; sinceLastMs = 1_000_000 }

    /** Feed 100 ms of 16 kHz PCM16 (1600 samples). Returns a transition when one is recognised. */
    fun feed(pcm: ByteArray, len: Int = pcm.size): Transition? {
        sinceLastMs = minOf(1_000_000, sinceLastMs + 100)
        val rms = Pcm.rms(pcm, 0, len)
        if (rms < cfg.silenceRms) {
            gapMs = minOf(1_000_000, gapMs + 100)
            if (post != null) postElapsed += 100
            hold = 0
            return null
        }
        val frame = Frame(bandsDb(pcm, len), 20 * log10(rms))
        val gap = gapMs
        gapMs = 0

        post?.let { p ->
            p.add(frame); postElapsed += 100
            if (p.size < cfg.postFrames) return null
            post = null
            // Shape only: the level is not evidence here, because in "Khmer priority" mode the captured
            // video gets quieter and louder by itself whenever the Khmer voice starts and stops (ducking).
            val changed = shapeDistance(mean(history), mean(p)) >= cfg.gapShapeDb
            return if (changed) fire(Reason.GAP, postElapsed, p) else { p.forEach(::push); null }
        }

        if (gap >= cfg.gapAlwaysMs && history.isNotEmpty()) return fire(Reason.LONG, 100, listOf(frame))
        if (gap >= cfg.gapMinMs && history.size >= cfg.preMinFrames) {
            post = arrayListOf(frame); postElapsed = 100; hold = 0
            return null
        }

        push(frame)
        val s = cfg.abruptShortFrames
        if (history.size >= cfg.preMinFrames + s) {
            val all = history.toList()
            val long = all.subList(0, all.size - s); val short = all.subList(all.size - s, all.size)
            val differs = shapeDistance(mean(long), mean(short)) >= cfg.abruptShapeDb && abs(level(long) - level(short)) >= cfg.abruptLevelDb
            hold = if (differs) hold + 1 else 0
            if (hold >= cfg.abruptHoldFrames) return fire(Reason.ABRUPT, (s + 1) * 100, short)
        }
        return null
    }

    private fun push(f: Frame) { history.addLast(f); while (history.size > cfg.preMaxFrames) history.removeFirst() }

    private fun fire(reason: Reason, agoMs: Int, newClip: List<Frame>): Transition? {
        val keep = newClip.toList()
        history.clear(); keep.forEach(::push); hold = 0
        if (sinceLastMs < cfg.refractoryMs) return null // too soon after the last one: treat as the same clip
        sinceLastMs = 0
        return Transition(reason, agoMs)
    }

    private fun level(f: Collection<Frame>): Double = f.sumOf { it.db } / f.size
    private fun mean(f: Collection<Frame>): DoubleArray {
        val m = DoubleArray(BANDS)
        for (x in f) for (i in 0 until BANDS) m[i] += x.bands[i]
        for (i in 0 until BANDS) m[i] /= f.size
        return m
    }
    /** RMS difference of two spectral shapes, in dB. */
    private fun shapeDistance(a: DoubleArray, b: DoubleArray): Double {
        var s = 0.0
        for (i in 0 until BANDS) { val d = a[i] - b[i]; s += d * d }
        return sqrt(s / BANDS)
    }

    // ---- spectral shape: 512-point FFT (Hann), 8 bands, dB relative to the mean of the bands --------

    private val re = DoubleArray(N)
    private val im = DoubleArray(N)

    private fun bandsDb(pcm: ByteArray, len: Int): DoubleArray {
        val e = DoubleArray(BANDS)
        val samples = len / 2
        var start = 0
        var windows = 0
        while (start + N <= samples && windows < 3) {
            for (i in 0 until N) { re[i] = Pcm.sample(pcm, (start + i) * 2) / 32768.0 * HANN[i]; im[i] = 0.0 }
            fft(re, im)
            for (b in 0 until BANDS) for (k in EDGES[b] until EDGES[b + 1]) e[b] += re[k] * re[k] + im[k] * im[k]
            start += N; windows++
        }
        var top = -1000.0
        for (b in 0 until BANDS) { e[b] = 10 * log10(e[b] / (EDGES[b + 1] - EDGES[b]) + 1e-12); top = maxOf(top, e[b]) }
        // Nothing counts below 40 dB under the strongest band. Without this floor the (absolute) noise
        // floor of empty bands would make the shape depend on how loud the clip is.
        var meanDb = 0.0
        for (b in 0 until BANDS) { e[b] = maxOf(e[b], top - 40.0); meanDb += e[b] }
        meanDb /= BANDS
        for (b in 0 until BANDS) e[b] -= meanDb
        return e
    }

    private companion object {
        const val N = 512
        const val BANDS = 8
        /** band edges in FFT bins (31.25 Hz each): 94, 312, 625, 1000, 1600, 2500, 4000, 6000, 8000 Hz */
        val EDGES = intArrayOf(3, 10, 20, 32, 51, 80, 128, 192, 256)
        val HANN = DoubleArray(N) { 0.5 - 0.5 * cos(2 * PI * it / (N - 1)) }
        val COS = DoubleArray(N / 2) { cos(2 * PI * it / N) }
        val SIN = DoubleArray(N / 2) { sin(2 * PI * it / N) }

        /** In-place iterative radix-2 FFT. */
        fun fft(re: DoubleArray, im: DoubleArray) {
            var j = 0
            for (i in 1 until N) {
                var bit = N shr 1
                while (j and bit != 0) { j = j xor bit; bit = bit shr 1 }
                j = j xor bit
                if (i < j) { val tr = re[i]; re[i] = re[j]; re[j] = tr; val ti = im[i]; im[i] = im[j]; im[j] = ti }
            }
            var size = 2
            while (size <= N) {
                val half = size / 2; val step = N / size
                var i = 0
                while (i < N) {
                    for (k in 0 until half) {
                        val wr = COS[k * step]; val wi = -SIN[k * step]
                        val a = i + k; val b = a + half
                        val tr = re[b] * wr - im[b] * wi; val ti = re[b] * wi + im[b] * wr
                        re[b] = re[a] - tr; im[b] = im[a] - ti
                        re[a] += tr; im[a] += ti
                    }
                    i += size
                }
                size *= 2
            }
        }
    }
}
