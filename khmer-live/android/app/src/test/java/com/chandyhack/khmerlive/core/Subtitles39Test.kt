package com.chandyhack.khmerlive.core

import com.chandyhack.khmerlive.web.BridgeJson
import org.json.JSONObject
import org.junit.Assert.*
import org.junit.Test
import java.util.Collections

/** 3.9 floating subtitles and output modes: timing, Khmer text shaping, subtitles-only without voice requests, bridge options. */
class Subtitles39Test {
    private var now = 0L
    private fun timeline() = SubtitleTimeline { now }

    @Test fun outputModes() {
        assertTrue(Output.speaks("both")); assertTrue(Output.shows("both"))
        assertTrue(Output.speaks("voice")); assertFalse(Output.shows("voice"))
        assertFalse(Output.speaks("subtitles")); assertTrue(Output.shows("subtitles"))
    }

    @Test fun shownWithTheVoiceNotBefore() {
        val t = timeline()
        t.translated(1, "សួស្តី", "hello", voiceWillSpeak = true)
        assertNull("waits for its voice", t.current())
        now = 1_000; t.voiceStarted(1)
        assertEquals("សួស្តី", t.current()?.khmer)
        assertEquals("hello", t.current()?.source)
        now = 1_000 + SubtitleTimeline.MIN_HOLD_MS + 1
        assertNull("gone after its reading time", t.current())
    }

    @Test fun neverLostWhenTheVoiceIsLateOrDropped() {
        val t = timeline()
        t.translated(1, "មួយ", "", voiceWillSpeak = true)
        now = SubtitleTimeline.WAIT_FOR_VOICE_MS
        assertEquals("shown anyway after the wait", "មួយ", t.current()?.khmer)
        t.translated(2, "ពីរ", "", voiceWillSpeak = true)
        t.voiceDropped(2) // catch-up / duplicate / no voice
        assertEquals("ពីរ", t.current()?.khmer)
    }

    @Test fun subtitlesOnlyShowAtOnceAndNewerReplaces() {
        val t = timeline()
        t.translated(1, "មួយ", "", voiceWillSpeak = false)
        assertEquals("មួយ", t.current()?.khmer)
        now = 500; t.translated(2, "ពីរ", "", voiceWillSpeak = false)
        assertEquals(2, t.current()?.id)
        t.clear(); assertNull(t.current())
    }

    @Test fun readingTimeFollowsLength() {
        assertEquals(SubtitleTimeline.MIN_HOLD_MS, SubtitleTimeline.holdMs("ok"))
        assertEquals(SubtitleTimeline.MAX_HOLD_MS, SubtitleTimeline.holdMs("ក".repeat(500)))
        val mid = SubtitleTimeline.holdMs("ក".repeat(40))
        assertTrue(mid in SubtitleTimeline.MIN_HOLD_MS + 1 until SubtitleTimeline.MAX_HOLD_MS)
    }

    @Test fun compactTailCutsAtABoundaryAndNeverInsideAKhmerCluster() {
        val short = "ខ្ញុំសុខសប្បាយ"
        assertEquals(short, SubtitleText.tail(short, 40))
        val long = "នេះជាប្រយោគទីមួយ។ ហើយនេះជាប្រយោគទីពីរដែលវែងជាងមុនបន្តិច"
        val out = SubtitleText.tail(long, 30)
        assertTrue(out.startsWith("… "))
        assertTrue(long.endsWith(out.removePrefix("… ")))
        assertFalse("a line never starts with a vowel sign or coeng", SubtitleText.isKhmerCombining(out.removePrefix("… ")[0]))
        // no boundary at all: still never starts on a combining sign
        val noSpace = "ក្ករ".repeat(20)
        val cut = SubtitleText.tail(noSpace, 21).removePrefix("… ")
        assertFalse(SubtitleText.isKhmerCombining(cut[0]))
        assertTrue(SubtitleText.maxChars("xl", false) < SubtitleText.maxChars("s", false))
        assertEquals(SubtitleText.maxChars("m", false) * 2, SubtitleText.maxChars("m", true))
    }

    // ---- subtitles only: no voice request at all ----------------------------------------------------

    private class Backend1 : Backend {
        override fun transcribe(wav: ByteArray, langHint: String?, previousWords: String?) = Transcript("hello " + Pcm.sample(wav, 44), "english", null, null)
        override fun translate(text: String, srcLang: String, context: List<Pair<String, String>>, cancel: CancelToken) = "ខ្មែរ $text"
    }

    private class CountingVoice : Voice {
        val prepared = Collections.synchronizedList(ArrayList<String>())
        private val engine = object : VoiceEngine {
            override val name = "fake"
            override fun prepare(text: String, rate: Double): Any = text
            override fun play(prepared: Any, cancel: CancelToken) {}
        }
        override fun prepare(text: String, rate: Double): Voice.Prepared? { prepared.add(text); return Voice.Prepared(engine, text) }
        override fun play(p: Voice.Prepared, cancel: CancelToken) {}
    }

    private fun runPipeline(speak: () -> Boolean): Pair<List<String>, List<String>> {
        val voice = CountingVoice()
        val shown = Collections.synchronizedList(ArrayList<String>())
        val started = Collections.synchronizedList(ArrayList<Int>())
        val ev = object : Pipeline.Events {
            override fun onTranslated(id: Int, khmer: String) { shown.add(khmer) }
            override fun onVoiceStart(id: Int) { started.add(id) }
            override fun onAudioSkipped(id: Int, reason: String) { fail("subtitles only is not a skip: $reason") }
        }
        val p = Pipeline(Backend1(), voice, ev, Pipeline.Options(retryDelayMs = 5, polish = false, speak = speak))
        try {
            for (n in 1..3) p.submit(ByteArray(32000).also { it[0] = n.toByte() })
            val end = System.currentTimeMillis() + 5000
            while (shown.size < 3 && System.currentTimeMillis() < end) Thread.sleep(5)
            Thread.sleep(100)
        } finally { p.close() }
        if (speak()) assertEquals("voice start reported per sentence", 3, started.size)
        return shown.toList() to voice.prepared.toList()
    }

    @Test fun subtitlesOnlyMakesNoVoiceRequest() {
        val (shown, prepared) = runPipeline { false }
        assertEquals(listOf("ខ្មែរ hello 1", "ខ្មែរ hello 2", "ខ្មែរ hello 3"), shown)
        assertTrue("no voice prepared = no voice request", prepared.isEmpty())
    }

    @Test fun voiceAndSubtitlesStillSpeakEverySentence() {
        val (shown, prepared) = runPipeline { true }
        assertEquals(3, shown.size)
        assertEquals(3, prepared.size)
    }

    // ---- bridge ----------------------------------------------------------------------------------

    @Test fun bridgeOptionsAreValidated() {
        val s = BridgeJson.settings("""{"liveOutput":"subtitles","subWindow":true,"subDual":true,"subSize":"xl","subOpacity":140,"subBg":"light","subLayout":"expanded","subVisible":false}""")
        assertEquals("subtitles", s.liveOutput); assertEquals(true, s.subWindow); assertEquals(true, s.subDual)
        assertEquals("xl", s.subSize); assertEquals(100, s.subOpacity); assertEquals("light", s.subBg)
        assertEquals("expanded", s.subLayout); assertEquals(false, s.subVisible)
        val bad = BridgeJson.settings("""{"liveOutput":"loud","subSize":"huge","subBg":"pink","subOpacity":"x","subWindow":"yes"}""")
        assertNull(bad.liveOutput); assertNull(bad.subSize); assertNull(bad.subBg); assertNull(bad.subOpacity); assertNull(bad.subWindow)
    }

    @Test fun diagnosticsReportOutputAndGeminiMuting() {
        val m = LiveMetrics
        val before = m.engineActive
        try {
            m.engineActive = "gemini"
            val j = JSONObject(BridgeJson.diagnostics(true, 100, "normal", "media", "balanced", "auto",
                subs = BridgeJson.SubtitleSettings(output = "subtitles", window = true)))
            assertEquals("subtitles", j.getString("liveOutput"))
            assertTrue("Gemini's voice is muted, not avoided", j.getBoolean("geminiVoiceMuted"))
            assertTrue(j.getJSONObject("subtitles").getBoolean("window"))
            assertFalse(j.toString().contains("ខ្មែរ")) // settings only, no text
        } finally { m.engineActive = before }
    }

    // ---- session transcript ------------------------------------------------------------------------

    @Test fun sessionHistoryKeepsOrderUpdatesInPlaceAndSearches() {
        val h = SessionHistory(3)
        h.heard(1, "Hello there", "en", 10); h.translated(1, "សួស្តី")
        h.heard(2, "你好", "zh", 20); h.failed(2)
        h.heard(2, "你好吗", "zh", 21) // Gemini Live grows a line: same id, updated in place
        assertEquals(2, h.all().size); assertEquals("你好吗", h.find(2)?.source); assertTrue(h.find(2)!!.failed)
        h.heard(3, "c", "en", 30); h.heard(4, "d", "en", 40)
        assertEquals("at most max lines, oldest dropped", listOf(2, 3, 4), h.all().map { it.id })
        h.heard(1, "Hello again", "en", 50); h.translated(1, "សួស្តីម្តងទៀត")
        assertEquals(listOf(1), h.search("សួស្តី").map { it.id })
        assertEquals(listOf(1), h.search("HELLO").map { it.id })
        assertEquals("blank query = everything", 3, h.search("  ").size)
        h.clear(); assertTrue(h.all().isEmpty())
    }

    @Test fun transcriptJsonHasNoAudioAndNullForUntranslated() {
        val h = SessionHistory(10)
        h.heard(1, "a", "en", 1); h.heard(2, "b", "en", 2); h.translated(2, "ខ")
        val a = org.json.JSONArray(BridgeJson.transcript(h.all()))
        assertTrue(a.getJSONObject(0).isNull("khmer")); assertEquals("ខ", a.getJSONObject(1).getString("khmer"))
        assertEquals(setOf("id", "source", "khmer", "lang", "at", "failed"), a.getJSONObject(1).keys().asSequence().toSet())
    }
}
