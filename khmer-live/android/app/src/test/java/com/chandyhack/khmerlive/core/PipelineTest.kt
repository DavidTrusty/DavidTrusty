package com.chandyhack.khmerlive.core

import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.util.Collections
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** Order, exactly-once, transitions, network trouble and refusals — with scripted backend and voice. */
class PipelineTest {
    private class Call(val n: Int, val hint: String?, val prompt: String?)

    private inner class FakeBackend : Backend {
        val calls = Collections.synchronizedList(ArrayList<Call>())
        val translateCalls = Collections.synchronizedList(ArrayList<Pair<String, List<Pair<String, String>>>>())
        val active = AtomicInteger(); val maxActive = AtomicInteger()
        /** per recording number: delay in ms */
        val delay = ConcurrentHashMap<Int, Long>()
        @Volatile var language = "french"
        @Volatile var transcribeError: ((Int) -> Exception?)? = null
        @Volatile var translateError: ((String) -> Exception?)? = null
        @Volatile var text: (Int) -> String = { w(it) }
        @Volatile var remaining: Int? = null
        @Volatile var translateGate: CountDownLatch? = null

        override fun transcribe(wav: ByteArray, langHint: String?, previousWords: String?): Transcript {
            // the first PCM sample of the test recording carries its number
            val n = Pcm.sample(wav, 44)
            calls.add(Call(n, langHint, previousWords))
            val a = active.incrementAndGet(); maxActive.accumulateAndGet(a, ::maxOf)
            try {
                Thread.sleep(delay[n] ?: 5)
                transcribeError?.invoke(n)?.let { throw it }
                return Transcript(text(n), language, remaining, if (remaining != null) "estimated" else null)
            } finally { active.decrementAndGet() }
        }

        override fun translate(text: String, srcLang: String, context: List<Pair<String, String>>, cancel: CancelToken): String {
            translateCalls.add(text to context)
            translateGate?.await(5, TimeUnit.SECONDS)
            translateError?.invoke(text)?.let { throw it }
            return "ខ្មែរ $text"
        }
    }

    private inner class FakeVoice(val playMs: Long = 10) : Voice {
        val spoken = Collections.synchronizedList(ArrayList<String>())
        val rates = Collections.synchronizedList(ArrayList<Double>())
        val playing = AtomicInteger(); val overlap = AtomicInteger()
        @Volatile var gate: CountDownLatch? = null
        private val engine = object : VoiceEngine {
            override val name = "fake"
            override fun prepare(text: String, rate: Double): Any = text
            override fun play(prepared: Any, cancel: CancelToken) {}
        }
        override fun prepare(text: String, rate: Double): Voice.Prepared? { rates.add(rate); return Voice.Prepared(engine, text) }
        override fun play(p: Voice.Prepared, cancel: CancelToken) {
            if (playing.incrementAndGet() > 1) overlap.incrementAndGet()
            spoken.add(p.data as String)
            gate?.await(5, TimeUnit.SECONDS)
            val end = System.currentTimeMillis() + playMs
            while (System.currentTimeMillis() < end && !cancel.cancelled) Thread.sleep(2)
            playing.decrementAndGet()
        }
    }

    private class Recorder : Pipeline.Events {
        val log = Collections.synchronizedList(ArrayList<String>())
        override fun onHeard(id: Int, text: String, lang: String) { log.add("heard $id $lang") }
        override fun onTranslated(id: Int, khmer: String) { log.add("km $id $khmer") }
        override fun onTranslateFailed(id: Int, source: String) { log.add("failed $id $source") }
        override fun onAudioSkipped(id: Int, reason: String) { log.add("skip $id $reason") }
        override fun onOnline(online: Boolean) { log.add("online $online") }
        override fun onRemaining(requests: Int, source: String?) { log.add("remaining $requests $source") }
        override fun onStretch(stretch: Double) { log.add("stretch $stretch") }
        override fun onFatal(e: ApiException) { log.add("fatal ${e.code} ${e.resetAt}") }
        fun of(prefix: String) = synchronized(log) { log.filter { it.startsWith(prefix) } }
    }

    /** the words "heard" in recording n — without digits, because digits are spelled out for the voice */
    private fun w(n: Int) = "s" + ('a' + n)
    private fun k(n: Int) = "ខ្មែរ " + w(n)

    private val backend = FakeBackend()
    private val events = Recorder()
    private var now = 0L
    private var pipe: Pipeline? = null

    private fun pipeline(voice: Voice, dropAllowed: Boolean = true, userRate: Double = 1.0) =
        Pipeline(backend, voice, events, Pipeline.Options(userRate = { userRate }, dropAllowed = { dropAllowed }, retryDelayMs = 5, polish = false), clock = { now }).also { pipe = it }

    @After fun tearDown() { pipe?.close() }

    /** one second of "audio" whose first sample is the recording number */
    private fun rec(n: Int) = ByteArray(32000).also { it[0] = n.toByte() }

    private fun waitFor(what: String, ms: Long = 5000, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + ms
        while (!cond()) { if (System.currentTimeMillis() > end) fail("timed out waiting for $what; log=${events.log}"); Thread.sleep(5) }
    }

    @Test fun spokenInTheOrderHeardExactlyOnceWithoutOverlap() {
        val voice = FakeVoice()
        val p = pipeline(voice)
        backend.delay[0] = 120; backend.delay[2] = 60 // the first recording is the slowest to come back
        for (n in 0 until 8) { p.submit(rec(n)); Thread.sleep(25) }
        waitFor("8 sentences") { voice.spoken.size == 8 }
        Thread.sleep(50)
        assertEquals((0 until 8).map { k(it) }, voice.spoken.toList())
        assertEquals((0 until 8).map { "km $it ${k(it)}" }, events.of("km"))
        assertEquals(0, voice.overlap.get())
        assertTrue("at most two recordings in recognition at once, was ${backend.maxActive.get()}", backend.maxActive.get() <= 2)
        assertEquals(2, backend.maxActive.get())
        assertEquals(8, backend.calls.size); assertEquals(8, backend.translateCalls.size) // nothing sent twice
    }

    @Test fun sendsContextAndLanguageHintWithARegularRecheck() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        for (n in 0 until 9) { p.submit(rec(n)); waitFor("sentence $n") { voice.spoken.size == n + 1 } }
        val hints = backend.calls.sortedBy { it.n }.map { it.hint }
        // no hint until the language was the same twice; then five hinted recordings, then one without as a re-check
        assertEquals(listOf(null, null, "fr", "fr", "fr", "fr", "fr", null, "fr"), hints)
        assertNull(backend.calls[0].prompt)
        assertEquals("sa sb sc", backend.calls.first { it.n == 3 }.prompt!!.trim())
        // translation context: the previous pairs, at most six
        assertEquals(emptyList<Pair<String, String>>(), backend.translateCalls[0].second)
        assertEquals(listOf(w(0) to k(0), w(1) to k(1)), backend.translateCalls[2].second)
        assertEquals(6, backend.translateCalls[8].second.size)
        assertEquals(w(2), backend.translateCalls[8].second.first().first)
        assertEquals("fr", p.language())
    }

    @Test fun aLanguageChangeDropsTheHintUntilItIsStableAgain() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        for (n in 0 until 3) { p.submit(rec(n)); waitFor("s$n") { voice.spoken.size == n + 1 } }
        backend.language = "english"
        for (n in 3 until 6) { p.submit(rec(n)); waitFor("s$n") { voice.spoken.size == n + 1 } }
        assertEquals(listOf(null, null, "fr", "fr", null, "en"), backend.calls.sortedBy { it.n }.map { it.hint })
    }

    @Test fun transitionCancelsWhatHasNotStartedAndForgetsContext() {
        val voice = FakeVoice(); voice.gate = CountDownLatch(1) // the first sentence keeps "speaking"
        val p = pipeline(voice)
        for (n in 0 until 4) { p.submit(rec(n)); waitFor("km $n") { events.of("km").size == n + 1 } }
        waitFor("first sentence speaking") { voice.spoken.size == 1 }
        backend.translateGate = CountDownLatch(1)
        p.submit(rec(4)); waitFor("translation 4 in flight") { backend.translateCalls.size == 5 }
        p.submit(rec(5)) // still being recognised or waiting when the clip changes

        p.transition()
        backend.translateGate!!.countDown(); backend.translateGate = null
        voice.gate!!.countDown()
        p.submit(rec(6)); p.submit(rec(7))
        waitFor("new clip spoken") { voice.spoken.size == 3 }
        Thread.sleep(80)

        // sentence 0 was already being spoken and finished; 1–3 were queued, 4 was being translated, 5 was on its way: all gone
        assertEquals(listOf(k(0), k(6), k(7)), voice.spoken.toList())
        assertEquals(listOf("skip 1 transition", "skip 2 transition", "skip 3 transition"), events.of("skip"))
        assertFalse(events.log.any { it.startsWith("km 4") || it.startsWith("km 5") })
        // the new clip starts without the old clip's words, context or language hint
        val first = backend.calls.first { it.n == 6 }
        assertNull(first.hint); assertNull(first.prompt)
        assertEquals(emptyList<Pair<String, String>>(), backend.translateCalls.first { it.first == w(6) }.second)
        assertEquals(0, voice.overlap.get())
    }

    @Test fun silenceStopsTheSentenceBeingSpoken() {
        val voice = FakeVoice(playMs = 3000)
        val p = pipeline(voice)
        p.submit(rec(0)); p.submit(rec(1))
        waitFor("speaking") { voice.playing.get() == 1 }
        val t0 = System.currentTimeMillis()
        p.silence()
        waitFor("stopped") { voice.playing.get() == 0 }
        assertTrue(System.currentTimeMillis() - t0 < 1000)
        Thread.sleep(50)
        assertEquals(1, voice.spoken.size)
    }

    @Test fun freeAllowanceUsedUpStopsEverythingAndIsReportedOnce() {
        val voice = FakeVoice()
        val p = pipeline(voice)
        backend.transcribeError = { n -> if (n >= 1) ApiException(402, "free_exhausted", 1_800_000_000) else null }
        for (n in 0 until 5) { p.submit(rec(n)); Thread.sleep(15) }
        waitFor("fatal") { events.of("fatal").isNotEmpty() }
        Thread.sleep(100)
        assertEquals(listOf("fatal free_exhausted 1800000000"), events.of("fatal"))
        val sent = backend.calls.size
        p.submit(rec(9)); Thread.sleep(50)
        assertEquals("nothing more is sent after the refusal", sent, backend.calls.size)
        assertTrue(backend.translateCalls.size <= 1)
        assertFalse(events.log.contains("online false"))
    }

    /**
     * 3.6.1 REGRESSION — the "stops after about five minutes" bug. A free recogniser's per-minute limit (429
     * rate_limited, or an older server's 402 free_exhausted with a reset a few seconds away) ended the whole session.
     * Now the session waits what the server asked, never reports a stop, and translates again by itself.
     * SIMULATED: a scripted backend and clock; no real provider.
     */
    @Test fun perMinuteLimitsForMinutesNeverEndTheSessionAndItResumesByItself() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        val limited = java.util.concurrent.atomic.AtomicBoolean(true)
        var older = false
        backend.transcribeError = { if (!limited.get()) null
            else if (older) ApiException(402, "free_exhausted", System.currentTimeMillis() / 1000 + 40)
            else ApiException(429, "rate_limited", 0, "", 20_000) }
        val limitedEvents = Collections.synchronizedList(ArrayList<Long>())
        val ev = object : Pipeline.Events by events { override fun onLimited(untilMs: Long) { limitedEvents.add(untilMs) } }
        pipe?.close()
        val q = Pipeline(backend, voice, ev, Pipeline.Options(userRate = { 1.0 }, dropAllowed = { true }, retryDelayMs = 5, polish = false), clock = { now }).also { pipe = it }
        p.close()
        q.submit(rec(0))
        waitFor("limited") { limitedEvents.isNotEmpty() }
        assertEquals("waits what the server asked", now + 20_000, limitedEvents[0])
        // six minutes of refusals, half of them in the older server's form
        var n = 1
        while (now < 6 * 60_000) { if (now > 3 * 60_000) older = true; now += 41_000; val before = backend.calls.size; q.submit(rec(n++ % 100)); waitFor("probe") { backend.calls.size > before } ; Thread.sleep(10) }
        assertTrue("never a stop: ${events.of("fatal")}", events.of("fatal").isEmpty())
        limited.set(false)
        now += 60_000; q.submit(rec(101))
        waitFor("translating again") { voice.spoken.isNotEmpty() }
        assertTrue(events.log.contains("online true"))
        assertTrue(events.of("fatal").isEmpty())
    }

    @Test fun aRefusalThatLastsUntilTomorrowStillStopsWithItsReason() {
        // the real daily allowance used up is NOT temporary: stop and say when it comes back (rule 9)
        val e = ApiException(402, "free_exhausted", System.currentTimeMillis() / 1000 + 6 * 3600)
        assertTrue(e.fatal); assertFalse(e.temporary)
        val brief = ApiException(402, "free_exhausted", System.currentTimeMillis() / 1000 + 90)
        assertFalse(brief.fatal); assertTrue(brief.temporary); assertTrue(brief.waitMs in 80_000..91_000)
        val r = ApiException(429, "rate_limited", 0, "", 30_000)
        assertFalse(r.fatal); assertTrue(r.temporary); assertEquals(30_000, r.waitMs)
        assertTrue(ApiException(403, "not_approved").fatal); assertTrue(ApiException(401, "unauthorized").fatal)
        assertTrue(ErrorMessages.retryable(brief))
    }

    @Test fun refusalDuringTranslationShowsTheWordsThenStops() {
        val p = pipeline(FakeVoice())
        backend.translateError = { ApiException(402, "free_exhausted", 123) }
        p.submit(rec(0))
        waitFor("fatal") { events.of("fatal").isNotEmpty() }
        assertEquals(listOf("heard 0 fr", "failed 0 sa", "fatal free_exhausted 123"), events.log.toList())
        assertEquals(1, backend.translateCalls.size) // not retried
    }

    @Test fun expiredAccessCodeIsFatal() {
        val p = pipeline(FakeVoice())
        backend.transcribeError = { ApiException.from(401, "{\"error\":\"unauthorized\",\"message\":\"\"}") }
        p.submit(rec(0))
        waitFor("fatal") { events.of("fatal").isNotEmpty() }
        assertEquals(listOf("fatal unauthorized 0"), events.of("fatal"))
    }

    @Test fun networkLossKeepsTheSessionAliveAndBacksOff() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        var fail = true
        backend.transcribeError = { if (fail) IOException("no route") else null }
        p.submit(rec(0))
        waitFor("offline") { events.log.contains("online false") }
        assertEquals(2, backend.calls.size) // one retry for the recording that hit the outage
        // while offline nothing is queued or sent …
        for (n in 1..5) p.submit(rec(n))
        Thread.sleep(60); assertEquals(2, backend.calls.size)
        // … until the back-off time passed: one recording probes the connection
        now += 1000
        p.submit(rec(6)); p.submit(rec(7))
        waitFor("probe") { backend.calls.size == 4 }
        Thread.sleep(30)
        assertEquals(listOf(0, 0, 6, 6), backend.calls.map { it.n })
        now += 1500; p.submit(rec(8)); Thread.sleep(40)
        assertEquals("back-off doubled to 2 s", 4, backend.calls.size)
        fail = false
        now += 600; p.submit(rec(9))
        waitFor("back online") { events.log.contains("online true") }
        p.submit(rec(10))
        waitFor("speaking again") { voice.spoken.size == 2 }
        assertEquals(listOf(k(9), k(10)), voice.spoken.toList())
        assertEquals(1, events.of("online false").size); assertTrue(events.of("fatal").isEmpty())
    }

    @Test fun serverErrorIsTreatedLikeAnOutageNotAStop() {
        val p = pipeline(FakeVoice())
        backend.transcribeError = { ApiException.from(502, "{\"error\":\"stt_failed\",\"message\":\"HTTP 500\"}") }
        p.submit(rec(0))
        waitFor("offline") { events.log.contains("online false") }
        assertTrue(events.of("fatal").isEmpty())
        assertEquals(1, backend.calls.size) // a server-side failure is not repeated at once
    }

    @Test fun failedTranslationShowsTheOriginalWordsAndTheNextSentenceGoesOn() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        backend.translateError = { t -> if (t == w(1)) TranslateException("translation was cut off") else null }
        for (n in 0 until 3) { p.submit(rec(n)); Thread.sleep(20) }
        waitFor("s2 spoken") { voice.spoken.size == 2 }
        assertEquals(listOf(k(0), k(2)), voice.spoken.toList())
        assertEquals(listOf("failed 1 sb"), events.of("failed"))
        assertEquals("one retry for the failed sentence", 2, backend.translateCalls.count { it.first == w(1) })
        // a failed sentence does not become context
        assertEquals(listOf(w(0) to k(0)), backend.translateCalls.last().second)
    }

    @Test fun khmerAsSourceIsNotTranslated() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        backend.language = "khmer"
        p.submit(rec(0)); p.submit(rec(1))
        waitFor("recognised") { backend.calls.size == 2 }
        Thread.sleep(80)
        assertTrue(backend.translateCalls.isEmpty()); assertTrue(voice.spoken.isEmpty())
    }

    @Test fun emptyRecognitionIsSkippedWithoutBlockingTheOrder() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        backend.text = { if (it == 1) "" else w(it) }
        for (n in 0 until 3) p.submit(rec(n))
        waitFor("two sentences") { voice.spoken.size == 2 }
        assertEquals(listOf(k(0), k(2)), voice.spoken.toList())
    }

    @Test fun voiceGetsNumberWordsSubtitlesKeepDigits() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        backend.text = { "2026" }
        p.submit(rec(0))
        waitFor("spoken") { voice.spoken.size == 1 }
        assertEquals("ខ្មែរ ពីរពាន់ម្ភៃប្រាំមួយ", voice.spoken[0])
        assertEquals(listOf("km 0 ខ្មែរ 2026"), events.of("km"))
    }

    @Test fun fallingBehindSpeedsUpThenDropsTheOldestAudioButNoSubtitle() {
        val voice = FakeVoice(); voice.gate = CountDownLatch(1)
        val p = pipeline(voice)
        backend.text = { w(it) + "x".repeat(60) } // each ≈ 4 s of speech
        for (n in 0 until 8) { p.submit(rec(n)); waitFor("km $n") { events.of("km").size == n + 1 } }
        waitFor("skips") { events.of("skip").size >= 3 }
        voice.gate!!.countDown()
        waitFor("queue spoken") { p.speechLagMs() == 0L && voice.playing.get() == 0 }
        val skipped = events.of("skip").map { it.split(" ")[1].toInt() }
        assertTrue("only catch-up skips: ${events.of("skip")}", events.of("skip").all { it.endsWith("catch_up") })
        assertEquals("the oldest waiting sentences are the ones dropped", skipped.sorted(), skipped)
        assertFalse("never the sentence being spoken, never the newest", 0 in skipped || 7 in skipped)
        assertEquals(8, events.of("km").size) // every subtitle was shown
        val spokenIds = voice.spoken.map { it.removePrefix("ខ្មែរ s")[0] - 'a' }
        assertEquals(spokenIds.sorted(), spokenIds); assertEquals(8 - skipped.size, spokenIds.size)
        assertTrue(spokenIds.toSet().intersect(skipped.toSet()).isEmpty())
        assertTrue("sped up, by at most 30 %: ${voice.rates}", voice.rates.max() > 1.0 && voice.rates.max() <= 1.3 + 1e-9)
    }

    @Test fun microphoneSourceNeverDropsAudio() {
        val voice = FakeVoice(); voice.gate = CountDownLatch(1)
        val p = pipeline(voice, dropAllowed = false)
        backend.text = { w(it) + "x".repeat(60) }
        for (n in 0 until 8) { p.submit(rec(n)); waitFor("km $n") { events.of("km").size == n + 1 } }
        voice.gate!!.countDown()
        waitFor("all spoken") { voice.spoken.size == 8 }
        assertTrue(events.of("skip").isEmpty())
    }

    @Test fun slowConnectionDoesNotBuildAQueueOfOldRecordings() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        backend.delay[0] = 200; backend.delay[1] = 200
        p.submit(rec(0)); p.submit(rec(1))
        waitFor("two in flight") { backend.calls.size == 2 }
        for (n in 2 until 10) p.submit(rec(n))
        waitFor("done") { voice.spoken.size == 5 }
        Thread.sleep(100)
        // 0 and 1 were in flight; of the eight that waited only the newest three were kept — and it is reported
        assertEquals(listOf(0, 1, 7, 8, 9).map { k(it) }, voice.spoken.toList())
        assertEquals((2..6).map { "skip $it slow_network" }, events.of("skip"))
    }

    @Test fun remainingAllowanceIsReportedAndStretchesRecordings() {
        val p = pipeline(FakeVoice(1))
        backend.remaining = 120
        p.submit(rec(0))
        waitFor("remaining") { events.of("stretch").isNotEmpty() }
        assertEquals(listOf("remaining 120 estimated"), events.of("remaining"))
        assertEquals(listOf("stretch 3.0"), events.of("stretch"))
    }

    @Test fun nothingHappensAfterClose() {
        val voice = FakeVoice()
        val p = pipeline(voice)
        p.close()
        p.submit(rec(0)); Thread.sleep(50)
        assertTrue(backend.calls.isEmpty())
    }

    // ---- 3.0: manual skip and replay -------------------------------------------------------------

    @Test fun manualSkipStopsTheVoiceAndAbandonsEverythingQueued() {
        // a long sentence (3 s) so a busy build machine cannot make "stopped at once" look like "finished"
        // catch-up dropping is off and only 3 recordings are submitted (= maxWaitingRecordings, so the
        // slow-network rule cannot drop one either): only the manual skip can drop anything here
        val voice = FakeVoice(playMs = 3000)
        val p = pipeline(voice, dropAllowed = false)
        for (n in 0 until 3) p.submit(rec(n))
        waitFor("first sentence speaking") { voice.spoken.size == 1 && voice.playing.get() == 1 }
        val t0 = System.currentTimeMillis()
        p.skip()
        waitFor("voice stopped") { voice.playing.get() == 0 }
        assertTrue("the sentence being spoken stops at once", System.currentTimeMillis() - t0 < 1500)
        Thread.sleep(300)
        assertEquals("log=${events.log}", listOf(k(0)), voice.spoken.toList())
        assertTrue("skipped sentences are reported, never silent: ${events.log}", events.of("skip").all { it.endsWith("skip") } && events.of("skip").isNotEmpty())
        // the next recording after the skip is handled normally, without the old context
        p.submit(rec(9))
        waitFor("sentence after skip") { voice.spoken.contains(k(9)) }
        assertEquals(emptyList<Pair<String, String>>(), backend.translateCalls.last().second)
    }

    @Test fun replaySpeaksTheLastSentenceOnceMore() {
        val voice = FakeVoice(1)
        val p = pipeline(voice)
        assertFalse("nothing to repeat yet", p.replay())
        p.submit(rec(0)); waitFor("s0") { voice.spoken.size == 1 }
        p.submit(rec(1)); waitFor("s1") { voice.spoken.size == 2 }
        assertEquals(k(1), p.lastKhmer())
        assertTrue(p.replay())
        waitFor("replayed") { voice.spoken.size == 3 }
        Thread.sleep(50)
        assertEquals(listOf(k(0), k(1), k(1)), voice.spoken.toList())
        assertEquals("replay is not a new translation", 2, backend.translateCalls.size)
    }
}
