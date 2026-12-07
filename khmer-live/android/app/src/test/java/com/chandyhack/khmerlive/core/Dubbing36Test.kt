package com.chandyhack.khmerlive.core

import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.util.Collections

/**
 * 3.6: the voice chosen from a recording reaches the voice engine with the right sentence, in order, and the fixed
 * choices never analyse anything. SIMULATED: scripted recognition / translation / voice and synthetic "speakers".
 */
class Dubbing36Test {
    private class Said(val text: String, val style: VoiceStyle?)

    private class FakeBackend : Backend {
        /** the recording is recognised by its length: 2.0 s → "sa", 2.1 s → "sb" … */
        override fun transcribe(wav: ByteArray, langHint: String?, previousWords: String?): Transcript {
            val n = Math.round(((wav.size - 44) / 32000.0 - 2.0) * 10).toInt()
            Thread.sleep(if (n == 0) 80 else 5) // the first one is the slowest to come back
            return Transcript("s" + ('a' + n), "chinese", null, null)
        }
        override fun translate(text: String, srcLang: String, context: List<Pair<String, String>>, cancel: CancelToken): String = "ខ្មែរ $text"
    }

    private class FakeVoice : Voice {
        val said = Collections.synchronizedList(ArrayList<Said>())
        private val engine = object : VoiceEngine {
            override val name = "fake"
            override fun prepare(text: String, rate: Double): Any = text
            override fun play(prepared: Any, cancel: CancelToken) {}
        }
        override fun prepare(text: String, rate: Double): Voice.Prepared? = prepare(text, rate, null)
        override fun prepare(text: String, rate: Double, style: VoiceStyle?): Voice.Prepared? { said.add(Said(text, style)); return Voice.Prepared(engine, text) }
        override fun play(p: Voice.Prepared, cancel: CancelToken) {}
    }

    private object Quiet : Pipeline.Events {
        override fun onHeard(id: Int, text: String, lang: String) {}
        override fun onTranslated(id: Int, khmer: String) {}
        override fun onTranslateFailed(id: Int, source: String) {}
        override fun onAudioSkipped(id: Int, reason: String) {}
        override fun onOnline(online: Boolean) {}
        override fun onRemaining(requests: Int, source: String?) {}
        override fun onStretch(stretch: Double) {}
        override fun onFatal(e: ApiException) {}
    }

    private var pipe: Pipeline? = null
    @After fun tearDown() { pipe?.close() }

    private fun run(mode: String, recordings: List<ByteArray>): Pair<FakeVoice, List<Boolean>> {
        val voice = FakeVoice()
        val autos = Collections.synchronizedList(ArrayList<Boolean>())
        val dub = SmartDubbing({ mode }, { "female" }) { _, _, _, auto -> autos.add(auto) }
        val p = Pipeline(FakeBackend(), voice, Quiet, Pipeline.Options(dubbing = dub, retryDelayMs = 5, polish = false, dropAllowed = { false })).also { pipe = it }
        for (r in recordings) { p.submit(r); Thread.sleep(15) }
        val end = System.currentTimeMillis() + 8000
        while (voice.said.size < recordings.size) { if (System.currentTimeMillis() > end) fail("only ${voice.said.size} of ${recordings.size} spoken"); Thread.sleep(5) }
        return voice to autos
    }

    // man, woman, man, a tone (music), woman — each with its own length so the scripted recogniser can tell them apart
    private fun scene() = listOf(Signals.speaker(115.0, 2.0), Signals.speaker(225.0, 2.1), Signals.speaker(115.0, 2.2),
        Signals.join(Signals.tones(23, mapOf(440.0 to 0.3))), Signals.speaker(225.0, 2.4))

    @Test fun eachSentenceIsSpokenWithTheVoiceOfItsOwnRecordingInOrder() {
        val (voice, autos) = run("auto", scene())
        assertEquals(listOf("sa", "sb", "sc", "sd", "se").map { "ខ្មែរ $it" }, voice.said.map { it.text })
        assertEquals(listOf("male", "female", "male", "male", "female"), voice.said.map { it.style!!.gender })
        assertEquals(listOf(false, false, false, true, false), voice.said.map { it.style!!.held }) // the tone changed nothing: the voice is held, and says so
        assertEquals("steady_tone", voice.said[3].style!!.reason)
        assertEquals(voice.said[0].style!!.speaker, voice.said[2].style!!.speaker)
        assertNotEquals(voice.said[0].style!!.speaker, voice.said[1].style!!.speaker)
        assert(autos.all { it })
    }

    @Test fun aFixedVoiceIsNeverAnalysedAndOriginalMeansSmartDubbingOnThisEngine() {
        val (fixed, autos) = run("male", scene().take(2))
        assertEquals(listOf("male", "male"), fixed.said.map { it.style!!.gender })
        assert(fixed.said.none { it.style!!.matched }); assert(autos.none { it })
        pipe?.close()
        val (orig, _) = run("original", scene().take(2))
        assertEquals(listOf("male", "female"), orig.said.map { it.style!!.gender })
    }

    @Test fun aSecondSpeakerOfTheSameKindIsTheSameVoiceWithADocumentedPitchChange() {
        assertTrue(Ssml.khmer("សួស្តី", "km-KH-PisethNeural", 1.0).contains("<prosody rate=") && !Ssml.khmer("សួស្តី", "km-KH-PisethNeural", 1.0).contains("pitch"))
        assertTrue(Ssml.khmer("សួស្តី", "km-KH-PisethNeural", 1.0, -6).contains("pitch=\"-6%\""))
        assertTrue(Ssml.khmer("សួស្តី", "km-KH-SreymomNeural", 1.0, 6).contains("pitch=\"+6%\""))
        assertTrue(Ssml.khmer("សួស្តី", "km-KH-SreymomNeural", 1.0, 80).contains("pitch=\"+12%\"")) // clamped
    }
}
