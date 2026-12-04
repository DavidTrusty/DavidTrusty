package com.chandyhack.khmerlive.core

import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.sin

/** In-place iterative radix-2 FFT of size [N] (512) and a Hann window; shared by the audio analysers. */
object Fft {
    const val N = 512
    val HANN = DoubleArray(N) { 0.5 - 0.5 * cos(2 * PI * it / (N - 1)) }
    private val COS = DoubleArray(N / 2) { cos(2 * PI * it / N) }
    private val SIN = DoubleArray(N / 2) { sin(2 * PI * it / N) }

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
