package com.chandyhack.khmerlive.core

import org.junit.Assert.*
import org.junit.Test
import java.math.BigInteger

class KhmerNumbersTest {
    @Test fun integers() {
        assertEquals("សូន្យ", KhmerNumbers.khmerInt(0))
        assertEquals("ដប់មួយ", KhmerNumbers.khmerInt(11))
        assertEquals("ម្ភៃប្រាំ", KhmerNumbers.khmerInt(25))
        assertEquals("មួយរយ", KhmerNumbers.khmerInt(100))
        assertEquals("ពីរពាន់ម្ភៃប្រាំមួយ", KhmerNumbers.khmerInt(2026))
        assertEquals("មួយម៉ឺនប្រាំពាន់", KhmerNumbers.khmerInt(15000))
        assertEquals("ពីរសែនប្រាំម៉ឺន", KhmerNumbers.khmerInt(250000))
        assertEquals("ពីរលាន", KhmerNumbers.khmerInt(2_000_000))
        assertEquals("បីប៊ីលានប្រាំរយលាន", KhmerNumbers.khmerInt(BigInteger("3500000000")))
        assertEquals("ដកប្រាំ", KhmerNumbers.khmerInt(-5))
    }

    @Test fun writtenNumbers() {
        assertEquals("មួយពាន់ពីររយហាសិប", KhmerNumbers.khmerNumber("1,250"))
        assertEquals("មួយលានពីរសែនបីម៉ឺនបួនពាន់ប្រាំរយហុកសិបប្រាំពីរ", KhmerNumbers.khmerNumber("1 234 567"))
        assertEquals("បីក្បៀសប្រាំ", KhmerNumbers.khmerNumber("3.5"))
        assertEquals("ពីរពាន់ម្ភៃប្រាំមួយ", KhmerNumbers.khmerNumber("២០២៦"))
        assertEquals("សូន្យ មួយ ពីរ", KhmerNumbers.khmerNumber("012"))
        assertEquals("abc", KhmerNumbers.khmerNumber("abc"))
    }

    /** Same vectors as khmer-live/server-node/test/khmerNumbers.test.ts */
    @Test fun sentences() {
        assertEquals("កើនឡើង ប្រាំ ភាគរយ នៅឆ្នាំ ពីរពាន់ម្ភៃប្រាំមួយ។", KhmerNumbers.speakable("កើនឡើង 5% នៅឆ្នាំ 2026។"))
        assertEquals("តម្លៃ ម្ភៃ ដុល្លារ ។", KhmerNumbers.speakable("តម្លៃ \$20 ។"))
        assertEquals("មនុស្ស បី, បួន នាក់", KhmerNumbers.speakable("មនុស្ស 3, 4 នាក់"))
        assertEquals("គ្មានលេខ", KhmerNumbers.speakable("គ្មានលេខ"))
        assertEquals("ដប់ អឺរ៉ូ និង មួយពាន់ រៀល", KhmerNumbers.speakable("10€ និង 1000៛"))
    }
}

class PcmTest {
    @Test fun wavHeader() {
        val pcm = ByteArray(32000) { (it % 7).toByte() }
        val w = Pcm.wav(pcm)
        assertEquals(44 + 32000, w.size)
        assertEquals("RIFF", String(w, 0, 4)); assertEquals("WAVE", String(w, 8, 4)); assertEquals("data", String(w, 36, 4))
        fun u32(o: Int) = (w[o].toInt() and 0xff) or ((w[o + 1].toInt() and 0xff) shl 8) or ((w[o + 2].toInt() and 0xff) shl 16) or ((w[o + 3].toInt() and 0xff) shl 24)
        assertEquals(36 + 32000, u32(4)); assertEquals(16000, u32(24)); assertEquals(32000, u32(28)); assertEquals(32000, u32(40))
        assertEquals(1, w[20].toInt()); assertEquals(1, w[22].toInt()); assertEquals(16, w[34].toInt())
        assertArrayEquals(pcm, w.copyOfRange(44, w.size))
    }

    @Test fun rmsAndGain() {
        val tone = Signals.join(Signals.tones(1, mapOf(440.0 to 0.5)))
        assertEquals(0.5 / Math.sqrt(2.0), Pcm.rms(tone), 0.01)
        assertEquals(0.0, Pcm.rms(ByteArray(3200)), 0.0)
        val half = tone.copyOf(); Pcm.applyGain(half, half.size, 0.5)
        assertEquals(0.25 / Math.sqrt(2.0), Pcm.rms(half), 0.01)
        val loud = tone.copyOf(); Pcm.applyGain(loud, loud.size, 10.0) // clips instead of wrapping around
        assertTrue(Pcm.rms(loud) > 0.9)
    }
}

class LangsTest {
    @Test fun normalises() {
        assertEquals("fr", Langs.norm("french")); assertEquals("fr", Langs.norm("fr-FR")); assertEquals("zh", Langs.norm("cmn-Hans"))
        assertEquals("km", Langs.norm("Khmer")); assertEquals("und", Langs.norm("")); assertEquals("und", Langs.norm(null))
        assertEquals("sw", Langs.norm("SW"))
        assertTrue(Langs.isWireCode("fr")); assertFalse(Langs.isWireCode("und")); assertFalse(Langs.isWireCode("french"))
        assertEquals("បារាំង", Langs.name("fr", true)); assertEquals("French", Langs.name("fr", false)); assertEquals("XX", Langs.name("xx", true))
    }
}

class SsmlTest {
    @Test fun buildsEscapedSsml() {
        val s = Ssml.khmer("A & B <c>", "km-KH-SreymomNeural", 1.2)
        assertTrue(s.contains("<voice name=\"km-KH-SreymomNeural\">"))
        assertTrue(s.contains("<prosody rate=\"+20%\">A &amp; B &lt;c&gt;</prosody>"))
        assertTrue(s.contains("xml:lang=\"km-KH\""))
        assertEquals("-10%", Ssml.ratePercent(0.9)); assertEquals("+0%", Ssml.ratePercent(1.0)); assertEquals("+100%", Ssml.ratePercent(5.0))
    }
}

class BacklogPolicyTest {
    private val p = BacklogPolicy()
    @Test fun speedsUpThenDrops() {
        assertEquals(1.0, p.boost(0), 1e-9); assertEquals(1.0, p.boost(4000), 1e-9) // 3.4: no hurry before 4 s
        assertEquals(1.1, p.boost(5500), 1e-9)
        assertEquals(1.15, p.boost(7000), 1e-9); assertEquals(1.15, p.boost(60_000), 1e-9) // 3.4: never more than +15 %
        assertFalse(p.mustDrop(14_000)); assertTrue(p.mustDrop(14_001))
        assertEquals(6500, p.estimateMs("x".repeat(100), 1.0)); assertEquals(3250, p.estimateMs("x".repeat(100), 2.0))
    }
}

class UsageMeterTest {
    @Test fun keepsWhatCouldNotBeReported() {
        val m = UsageMeter()
        assertFalse(m.flush { _, _ -> fail("nothing to report") })
        m.addListen(12.5); m.addAzureChars(40)
        assertFalse(m.flush { _, _ -> throw java.io.IOException("offline") })
        m.addListen(7.5); m.addAzureChars(2)
        var got: Pair<Double, Int>? = null
        assertTrue(m.flush { l, c -> got = l to c })
        assertEquals(20.0 to 42, got)
        assertFalse(m.flush { _, _ -> fail("already reported: must not be sent twice") })
    }
}

class AzureTokenCacheTest {
    @Test fun reusesForEightMinutes() {
        var now = 0L; var calls = 0
        val c = AzureTokenCache({ AzureToken("t${++calls}", "southeastasia", 600) }, { now })
        assertEquals("t1", c.get().token); now = 7 * 60_000; assertEquals("t1", c.get().token)
        now = 8 * 60_000 + 1; assertEquals("t2", c.get().token)
        c.invalidate(); assertEquals("t3", c.get().token)
    }
}

class SilenceWatchTest {
    @Test fun blockedOnlyWhenMediaIsActive() {
        val w = SilenceWatch()
        repeat(199) { assertEquals(SilenceWatch.Hint.NONE, w.feed(0.0, true)) }
        assertEquals(SilenceWatch.Hint.BLOCKED, w.feed(0.0, true))
        assertEquals(SilenceWatch.Hint.NONE, w.feed(0.05, true)) // sound: everything resets
        repeat(899) { assertEquals(SilenceWatch.Hint.NONE, w.feed(0.0, false)) }
        assertEquals(SilenceWatch.Hint.QUIET, w.feed(0.0, false))
    }

    @Test fun interruptedActivityDoesNotAccumulate() {
        val w = SilenceWatch()
        repeat(150) { w.feed(0.0, true) }
        w.feed(0.0, false)
        repeat(150) { assertNotEquals(SilenceWatch.Hint.BLOCKED, w.feed(0.0, true)) }
    }
}

class TranslateStreamParserTest {
    private val khmer = "សួស្តី អ្នកទាំងអស់គ្នា។"

    @Test fun splitsAtSeparatorEvenInsideACharacter() {
        val all = khmer.toByteArray() + byteArrayOf(0x1E) + "{\"ok\":true,\"provider\":\"x\",\"future\":1}".toByteArray()
        for (chunk in listOf(1, 2, 5, 1000)) {
            val p = TranslateStreamParser()
            var o = 0
            while (o < all.size) { val n = minOf(chunk, all.size - o); p.feed(all.copyOfRange(o, o + n)); o += n }
            assertEquals(khmer, p.finish())
        }
    }

    @Test fun missingTrailerIsAFailure() {
        val p = TranslateStreamParser(); p.feed(khmer.toByteArray())
        assertEquals(khmer, p.textSoFar())
        assertThrows(TranslateException::class.java) { p.finish() }
    }

    @Test fun errorTrailerIsAFailure() {
        val p = TranslateStreamParser(); p.feed(byteArrayOf(0x1E) + "{\"error\":\"translate_failed\",\"message\":\"x\"}".toByteArray())
        val e = assertThrows(TranslateException::class.java) { p.finish() }
        assertEquals("translate_failed", e.message)
        val q = TranslateStreamParser(); q.feed("abc".toByteArray() + byteArrayOf(0x1E) + "not json".toByteArray())
        assertThrows(TranslateException::class.java) { q.finish() }
    }
}

class VoiceChainTest {
    private class Fake(override val name: String, var error: Exception? = null) : VoiceEngine {
        var prepared = 0
        override fun prepare(text: String, rate: Double): Any { prepared++; error?.let { throw it }; return "$name:$text" }
        override fun play(prepared: Any, cancel: CancelToken) {}
    }

    @Test fun freeAllowanceSpentMovesToTheNextEngineForGood() {
        val azure = Fake("azure", ApiException(402, "free_exhausted", 1234)); val device = Fake("device")
        val changes = ArrayList<String>()
        val chain = VoiceChain(listOf(azure, device)) { from, to, why -> changes.add("$from>$to:$why") }
        assertEquals("device:a", chain.prepare("a", 1.0)!!.data)
        assertEquals("device:b", chain.prepare("b", 1.0)!!.data)
        assertEquals(1, azure.prepared) // refused once, never asked again
        assertEquals(listOf("azure>device:free_exhausted"), changes)
        assertEquals("device", chain.current())
    }

    @Test fun nothingAfterTheLastEngine() {
        val azure = Fake("azure", ApiException(402, "free_exhausted"))
        val changes = ArrayList<String>()
        val chain = VoiceChain(listOf(azure)) { from, to, why -> changes.add("$from>$to:$why") }
        assertNull(chain.prepare("a", 1.0)); assertNull(chain.prepare("b", 1.0))
        assertEquals(listOf("azure>null:free_exhausted"), changes)
        assertNull(chain.current())
    }

    @Test fun transientFailureFallsBackForOneSentenceAndRetiresAfterThree() {
        // 4.1.1: a NETWORK failure no longer counts toward retiring the natural voice (an outage cost it for the rest of a
        // long session); the engine rests for a minute and is tried again. Other repeated failures still retire it.
        var t = 0L
        val azure = Fake("azure", java.io.IOException("net")); val device = Fake("device")
        val changes = ArrayList<String>()
        val chain = VoiceChain(listOf(azure, device), { t }) { from, to, _ -> changes.add("$from>$to") }
        assertEquals("device:1", chain.prepare("1", 1.0)!!.data); assertTrue(changes.isEmpty())
        azure.error = null
        assertEquals("device:2", chain.prepare("2", 1.0)!!.data) // resting: not asked during the minute
        t += VoiceChain.REST_MS
        assertEquals("azure:3", chain.prepare("3", 1.0)!!.data) // recovered: strikes are forgotten
        azure.error = java.io.IOException("net")
        repeat(10) { t += VoiceChain.REST_MS; chain.prepare("x", 1.0) }
        assertTrue("network failures never retire it: $changes", changes.isEmpty())
        azure.error = IllegalStateException("bad audio")
        t += VoiceChain.REST_MS // past the last rest
        repeat(3) { chain.prepare("x", 1.0) }
        assertEquals(listOf("azure>device"), changes)
    }
}
