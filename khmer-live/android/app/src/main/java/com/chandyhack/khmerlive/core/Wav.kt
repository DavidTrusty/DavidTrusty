package com.chandyhack.khmerlive.core

import java.io.IOException

/** Reads the WAV files Android's text-to-speech writes (PCM 8/16 bit, mono or stereo) and brings them to 24 kHz mono PCM16. */
object Wav {
    class Audio(val rate: Int, val channels: Int, val bits: Int, val data: ByteArray)

    private fun u16(b: ByteArray, o: Int) = (b[o].toInt() and 0xff) or ((b[o + 1].toInt() and 0xff) shl 8)
    private fun u32(b: ByteArray, o: Int) = u16(b, o) or (u16(b, o + 2) shl 16)

    @Throws(IOException::class)
    fun parse(file: ByteArray): Audio {
        if (file.size < 44 || String(file, 0, 4, Charsets.US_ASCII) != "RIFF" || String(file, 8, 4, Charsets.US_ASCII) != "WAVE") throw IOException("not a WAV file")
        var o = 12
        var rate = 0; var channels = 0; var bits = 0; var format = 0
        while (o + 8 <= file.size) {
            val id = String(file, o, 4, Charsets.US_ASCII)
            val size = u32(file, o + 4)
            val body = o + 8
            if (id == "fmt " && body + 16 <= file.size) {
                format = u16(file, body); channels = u16(file, body + 2); rate = u32(file, body + 4); bits = u16(file, body + 14)
            } else if (id == "data") {
                if (format != 1 || channels !in 1..2 || bits !in setOf(8, 16) || rate !in 8000..48000) throw IOException("unsupported WAV ($format/$channels/$bits/$rate)")
                // some engines write the header before they know the length (size 0 or -1): take what is there
                val end = if (size <= 0 || body + size > file.size) file.size else body + size
                return Audio(rate, channels, bits, file.copyOfRange(body, end))
            }
            if (size < 0) break
            o = body + size + (size and 1)
        }
        throw IOException("WAV without audio")
    }

    /** Mono PCM16 at [outRate] (linear interpolation: speech from a TTS engine, no need for more). */
    fun toMono16(a: Audio, outRate: Int = 24000): ByteArray {
        val frame = a.channels * a.bits / 8
        val n = a.data.size / frame
        val mono = ShortArray(n)
        for (i in 0 until n) {
            var s = 0
            for (c in 0 until a.channels) {
                val p = i * frame + c * a.bits / 8
                s += if (a.bits == 16) Pcm.sample(a.data, p).toShort().toInt() else ((a.data[p].toInt() and 0xff) - 128) shl 8
            }
            mono[i] = (s / a.channels).toShort()
        }
        val outN = if (a.rate == outRate) n else (n.toLong() * outRate / a.rate).toInt()
        val out = ByteArray(outN * 2)
        for (i in 0 until outN) {
            val v: Int = if (a.rate == outRate) mono[i].toInt() else {
                val pos = i.toDouble() * a.rate / outRate
                val i0 = pos.toInt().coerceAtMost(n - 1); val i1 = minOf(n - 1, i0 + 1)
                (mono[i0] + (mono[i1] - mono[i0]) * (pos - i0)).toInt()
            }
            out[i * 2] = v.toByte(); out[i * 2 + 1] = (v shr 8).toByte()
        }
        return out
    }
}
