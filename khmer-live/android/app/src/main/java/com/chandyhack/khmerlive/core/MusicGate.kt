package com.chandyhack.khmerlive.core

import kotlin.math.exp
import kotlin.math.ln
import kotlin.math.log10
import kotlin.math.sqrt

/**
 * Decides, for one finished recording (16 kHz PCM16), whether it is worth a recognition request.
 * Free allowances count requests, and Whisper invents words on music, so recordings that are
 * plainly silence or plainly music are not sent.
 *
 * CONSERVATIVE BY DESIGN: anything that is not clearly music or silence is sent. A wrongly skipped
 * recording loses a sentence; a wrongly sent one only costs a request. When in doubt → [Verdict.SEND].
 *
 * Heuristic (simple, explainable, NOT tuned on real app audio):
 *  - level of every 25 ms slice. Speech is syllabic: its level goes up and down several times a
 *    second and drops into short gaps between words. Sustained music has a steady level.
 *      modulation = standard deviation (dB) of the sounding slices
 *      dips       = share of slices more than [dipDb] under the loud (90th percentile) level
 *  - spectral flatness (geometric / arithmetic mean of the power spectrum, 300 Hz – 4 kHz) of every
 *    100 ms frame: ≈0 for tones, ≈1 for noise. Music is tonal; noise (rain, applause) is left alone.
 * MUSIC only when ALL hold: at least [minSeconds] long, modulation < [maxModulationDb], dips <
 * [maxDipShare], mean flatness < [maxFlatness]. Speech over background music normally keeps its
 * modulation and gaps, and is therefore sent.
 */
class MusicGate(
    private val silenceRms: Double = 0.0008,
    private val minSeconds: Double = 2.0,
    private val maxModulationDb: Double = 3.0,
    private val dipDb: Double = 15.0,
    private val maxDipShare: Double = 0.02,
    private val maxFlatness: Double = 0.3,
) {
    enum class Verdict { SEND, MUSIC, SILENCE }
    data class Result(val verdict: Verdict, val modulationDb: Double, val dipShare: Double, val flatness: Double)

    private val re = DoubleArray(Fft.N)
    private val im = DoubleArray(Fft.N)

    fun classify(pcm: ByteArray, len: Int = pcm.size): Result {
        val slice = 400 * 2 // 25 ms
        val levels = ArrayList<Double>()
        var loudest = 0.0
        var o = 0
        while (o + slice <= len) {
            val r = Pcm.rms(pcm, o, o + slice)
            loudest = maxOf(loudest, r)
            levels.add(20 * log10(r + 1e-9))
            o += slice
        }
        if (loudest < silenceRms) return Result(Verdict.SILENCE, 0.0, 0.0, 0.0)
        val seconds = len / 2.0 / Pcm.RATE
        val silenceDb = 20 * log10(silenceRms)
        val sounding = levels.filter { it > silenceDb }
        val mean = sounding.average()
        val modulation = sqrt(sounding.sumOf { (it - mean) * (it - mean) } / sounding.size)
        val p90 = levels.sorted()[((levels.size - 1) * 0.9).toInt()]
        val dips = levels.count { it < p90 - dipDb }.toDouble() / levels.size
        val flat = meanFlatness(pcm, len)
        val music = seconds >= minSeconds && modulation < maxModulationDb && dips < maxDipShare && flat < maxFlatness
        return Result(if (music) Verdict.MUSIC else Verdict.SEND, modulation, dips, flat)
    }

    fun shouldSend(pcm: ByteArray): Boolean = classify(pcm).verdict == Verdict.SEND

    /** Mean spectral flatness of the sounding 100 ms frames (first 512 samples of each). */
    private fun meanFlatness(pcm: ByteArray, len: Int): Double {
        var sum = 0.0
        var n = 0
        var o = 0
        val frame = Pcm.WINDOW
        while (o + Fft.N * 2 <= len) {
            if (Pcm.rms(pcm, o, minOf(len, o + frame)) >= silenceRms) {
                for (i in 0 until Fft.N) { re[i] = Pcm.sample(pcm, o + i * 2) / 32768.0 * Fft.HANN[i]; im[i] = 0.0 }
                Fft.fft(re, im)
                var logSum = 0.0; var linSum = 0.0; var k = 0
                for (b in LOW_BIN until HIGH_BIN) {
                    val p = re[b] * re[b] + im[b] * im[b] + 1e-12
                    logSum += ln(p); linSum += p; k++
                }
                sum += exp(logSum / k) / (linSum / k); n++
            }
            o += frame
        }
        return if (n == 0) 1.0 else sum / n
    }

    private companion object {
        const val LOW_BIN = 10   // 312 Hz
        const val HIGH_BIN = 128 // 4 kHz
    }
}
