package com.chandyhack.khmerlive.core

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.sin

/** 3.4: loudness, limiter, phone-voice WAV handling, speech tidy-up and timings. Pure JVM: no device, no real voice. */
class Voice34Test {
    /** speech-like test signal: a 220 Hz tone whose loudness swings 4 times a second, with peaks [peak] (0..1) */
    private fun speech(seconds: Double, peak: Double, rate: Int = 24000): ByteArray {
        val n = (seconds * rate).toInt()
        val out = ByteArray(n * 2)
        for (i in 0 until n) {
            val env = 0.25 + 0.75 * abs(sin(2 * PI * 2 * i / rate))
            val v = (sin(2 * PI * 220 * i / rate) * env * peak * 32767).toInt()
            out[i * 2] = v.toByte(); out[i * 2 + 1] = (v shr 8).toByte()
        }
        return out
    }
    private fun peak(pcm: ByteArray): Double { var p = 0; var i = 0; while (i + 1 < pcm.size) { p = maxOf(p, abs(Pcm.sample(pcm, i).toShort().toInt())); i += 2 }; return p / 32768.0 }
    private fun db(x: Double) = 20 * log10(x)
    private fun run(l: VoiceLeveler, pcm: ByteArray, vol: Double, boost: Double, chunk: Int = 4800): ByteArray {
        val out = java.io.ByteArrayOutputStream()
        l.prime(pcm)
        var o = 0
        while (o < pcm.size) { val n = minOf(chunk, pcm.size - o); out.write(l.process(pcm.copyOfRange(o, o + n), n, vol, boost, learn = false)); o += n }
        out.write(l.flush(vol, boost))
        return out.toByteArray()
    }

    @Test fun aQuietVoiceIsBroughtToTheSameLevelAsALoudOne() {
        val quiet = run(VoiceLeveler(), speech(3.0, 0.08), 1.0, 0.0)
        val loud = run(VoiceLeveler(), speech(3.0, 0.7), 1.0, 0.0)
        assertTrue("quiet voice raised", Pcm.rms(quiet) > Pcm.rms(speech(3.0, 0.08)) * 2.5)
        assertEquals("both end near the same level", db(Pcm.rms(quiet)), db(Pcm.rms(loud)), 1.0)
    }

    @Test fun boostMakesItLouderAndNothingEverClips() {
        val src = speech(3.0, 0.5)
        val normal = run(VoiceLeveler(), src, 1.0, 0.0)
        val plus3 = run(VoiceLeveler(), src, 1.0, 3.0)
        val plus9 = run(VoiceLeveler(), src, 1.0, 9.0)
        val extreme = run(VoiceLeveler(), src, 2.0, 9.0) // volume slider at 200 % and Maximum
        assertEquals("+3 dB is +3 dB while the limiter is idle", 3.0, db(Pcm.rms(plus3)) - db(Pcm.rms(normal)), 0.6)
        assertTrue("+9 dB is clearly louder than +3 dB", db(Pcm.rms(plus9)) - db(Pcm.rms(plus3)) > 2.5)
        for (o in listOf(normal, plus3, plus9, extreme)) assertTrue("peak ${peak(o)} stays under the ceiling", peak(o) <= 0.895)
        assertEquals("same length: nothing lost in the look-ahead", src.size, plus9.size)
    }

    @Test fun theLimiterGainMovesSmoothly() {
        // a sudden loud burst after quiet speech: the output must not jump from one sample to the next more than the input does
        val a = speech(1.0, 0.2); val b = speech(1.0, 0.95)
        val out = run(VoiceLeveler(), a + b, 1.5, 9.0)
        var worst = 0
        var i = 2
        while (i + 1 < out.size) { worst = maxOf(worst, abs(Pcm.sample(out, i).toShort() - Pcm.sample(out, i - 2).toShort())); i += 2 }
        // a 220 Hz tone at the ceiling moves at most ~1 700 per sample at 24 kHz; a click would be far above
        assertTrue("no click: largest step $worst", worst < 4000)
        assertTrue(peak(out) <= 0.895)
    }

    @Test fun streamingInSmallPiecesGivesTheSameAudio() {
        val src = speech(2.0, 0.4)
        assertArrayEquals(run(VoiceLeveler(), src, 1.0, 6.0, chunk = 4800), run(VoiceLeveler(), src, 1.0, 6.0, chunk = 962))
    }

    @Test fun boostLevelsAndHeadphoneSafety() {
        assertEquals(listOf(0.0, 3.0, 6.0, 9.0), VoiceBoost.entries.map { it.db })
        assertEquals(VoiceBoost.NORMAL, VoiceBoost.of(null)); assertEquals(VoiceBoost.NORMAL, VoiceBoost.of("loudest"))
        assertEquals(VoiceBoost.STRONG, VoiceBoost.of("strong"))
        assertEquals("with headphones Maximum is held at +6 dB", VoiceBoost.STRONG, VoiceBoost.MAXIMUM.effective(headphones = true))
        assertEquals(VoiceBoost.MAXIMUM, VoiceBoost.MAXIMUM.effective(headphones = false))
        assertEquals(VoiceBoost.ENHANCED, VoiceBoost.ENHANCED.effective(headphones = true))
    }

    @Test fun phoneVoiceWavIsReadAndBroughtTo24kHzMono() {
        val pcm16k = speech(1.0, 0.5, rate = 16000)
        val a = Wav.parse(Pcm.wav(pcm16k, 16000))
        assertEquals(16000, a.rate); assertEquals(1, a.channels)
        val out = Wav.toMono16(a, 24000)
        assertEquals(24000 * 2, out.size)
        assertEquals("level kept", Pcm.rms(pcm16k), Pcm.rms(out), 0.01)
        // a header written before the length was known (size 0), as some engines do
        val broken = Pcm.wav(pcm16k, 16000).also { it[40] = 0; it[41] = 0; it[42] = 0; it[43] = 0 }
        assertEquals(pcm16k.size, Wav.parse(broken).data.size)
        try { Wav.parse(ByteArray(60)); assertTrue("must refuse", false) } catch (_: java.io.IOException) { }
    }

    @Test fun khmerSentenceIsTidiedForTheVoiceWithoutChangingWords() {
        assertEquals("សួស្តី អ្នកទាំងអស់គ្នា។", KhmerSpeech.polish("  សួស្តី   អ្នកទាំងអស់គ្នា "))
        assertEquals("តើអ្នកសុខសប្បាយទេ?", KhmerSpeech.polish("តើអ្នកសុខសប្បាយទេ?"))
        assertEquals("គាត់និយាយថា ល្អណាស់។", KhmerSpeech.polish("**គាត់និយាយថា** «ល្អណាស់» 😀"))
        assertEquals("នេះជាប្រយោគ។", KhmerSpeech.polish("នេះជាប្រយោគ."))
        assertEquals("already ended", "ចប់ហើយ។", KhmerSpeech.polish("ចប់ហើយ។"))
        assertEquals("", KhmerSpeech.polish("   "))
        assertEquals("OK", KhmerSpeech.polish("OK")) // no Khmer: nothing added
    }

    @Test fun theVoiceHurriesLessThanBefore() {
        val p = BacklogPolicy()
        assertEquals("no speed-up while less than 4 s behind", 1.0, p.boost(3900), 0.0001)
        assertTrue("never more than 15 % faster", p.boost(60_000) <= 1.1501)
        assertTrue("the drop rule is unchanged", p.mustDrop(14_001) && !p.mustDrop(14_000))
    }

    @Test fun timingsAreMeasuredPerSentenceAndHoldNoText() {
        var now = 1000L
        val t = LatencyTracker({ now })
        t.cut(1, audioMs = 3200)
        now += 420; t.stt(1, 420, providerMs = 260)
        now += 30; t.translateStart(1)
        now += 610; t.translated(1, 610, firstMs = 380, providerMs = 520)
        now += 240; t.voiceReady(1, 240)
        now += 50; t.voiceStart(1)
        val s = t.summary()
        assertEquals(1, s.samples); assertEquals(3200L, s.audioMs); assertEquals(420L, s.sttMs); assertEquals(260L, s.sttProviderMs)
        assertEquals(30L, s.orderWaitMs); assertEquals(610L, s.translateMs); assertEquals(380L, s.translateFirstMs); assertEquals(240L, s.voiceMs)
        assertEquals(50L, s.queueMs); assertEquals(1350L, s.totalMs)
        // a sentence that never reached the voice is not a sample
        t.cut(2, 1000); t.stt(2, 300, null); t.dropped(2); t.voiceStart(2)
        assertEquals(1, t.summary().samples)
        t.reset(); assertNull(t.summary().totalMs); assertFalse(t.summary().samples > 0)
    }

    @Test fun theFirstSentenceOfASessionDoesNotJumpInLevelWhenTheMeasurementArrives() {
        // streamed audio, nothing primed: the gain is learned while the sentence is already playing
        val l = VoiceLeveler()
        val src = speech(2.0, 0.06)
        val out = java.io.ByteArrayOutputStream()
        var o = 0
        while (o < src.size) { val n = minOf(4800, src.size - o); out.write(l.process(src.copyOfRange(o, o + n), n, 1.0, 0.0)); o += n }
        out.write(l.flush(1.0, 0.0))
        val pcm = out.toByteArray()
        // level per 50 ms: it may rise, but never more than 2.5 dB from one window to the next beyond what the signal itself does
        var worst = 0.0
        var w = 2400
        while (w + 2400 <= pcm.size) {
            val a = Pcm.rms(pcm, w - 2400, w) / maxOf(1e-6, Pcm.rms(src, w - 2400, w)); val b = Pcm.rms(pcm, w, w + 2400) / maxOf(1e-6, Pcm.rms(src, w, w + 2400))
            worst = maxOf(worst, abs(db(b / a))); w += 2400
        }
        assertTrue("gain moves gradually: worst step $worst dB per 50 ms", worst < 2.5)
        assertTrue("and it does get louder", Pcm.rms(pcm, pcm.size - 24000, pcm.size) > Pcm.rms(src, src.size - 24000, src.size) * 1.8)
    }
}
