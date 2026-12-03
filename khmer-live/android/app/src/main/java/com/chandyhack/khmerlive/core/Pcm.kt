package com.chandyhack.khmerlive.core

import kotlin.math.sqrt

/** PCM16LE mono helpers. Recognition audio is 16 kHz, the Khmer voice 24 kHz. */
object Pcm {
    const val RATE = 16000
    const val BYTES_PER_SEC = 32000
    /** 100 ms of 16 kHz PCM16 */
    const val WINDOW = 3200

    /** Wraps raw PCM in a 44-byte WAV header (what api/transcribe.php expects). */
    fun wav(pcm: ByteArray, rate: Int = RATE): ByteArray {
        val out = ByteArray(44 + pcm.size)
        fun str(o: Int, s: String) { for (i in s.indices) out[o + i] = s[i].code.toByte() }
        fun u32(o: Int, v: Int) { out[o] = v.toByte(); out[o + 1] = (v shr 8).toByte(); out[o + 2] = (v shr 16).toByte(); out[o + 3] = (v shr 24).toByte() }
        fun u16(o: Int, v: Int) { out[o] = v.toByte(); out[o + 1] = (v shr 8).toByte() }
        str(0, "RIFF"); u32(4, 36 + pcm.size); str(8, "WAVE"); str(12, "fmt ")
        u32(16, 16); u16(20, 1); u16(22, 1)
        u32(24, rate); u32(28, rate * 2); u16(32, 2); u16(34, 16)
        str(36, "data"); u32(40, pcm.size)
        System.arraycopy(pcm, 0, out, 44, pcm.size)
        return out
    }

    fun sample(pcm: ByteArray, i: Int): Int = (pcm[i].toInt() and 0xff) or (pcm[i + 1].toInt() shl 8)

    /** Root-mean-square level (0..1) of pcm[from, to). */
    fun rms(pcm: ByteArray, from: Int = 0, to: Int = pcm.size): Double {
        var s = 0.0
        var n = 0
        var i = from and 1.inv()
        while (i + 1 < to) {
            val v = sample(pcm, i) / 32768.0
            s += v * v; n++; i += 2
        }
        return if (n > 0) sqrt(s / n) else 0.0
    }

    /** In-place gain with clipping. gain 1.0 = unchanged. */
    fun applyGain(pcm: ByteArray, len: Int, gain: Double) {
        if (gain == 1.0) return
        var i = 0
        while (i + 1 < len) {
            val v = (sample(pcm, i) * gain).toInt().coerceIn(-32768, 32767)
            pcm[i] = v.toByte(); pcm[i + 1] = (v shr 8).toByte()
            i += 2
        }
    }
}
