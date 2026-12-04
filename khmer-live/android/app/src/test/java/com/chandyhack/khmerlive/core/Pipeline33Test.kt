package com.chandyhack.khmerlive.core

import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

/** 3.3 pipeline behaviour: repeats not spoken twice, catch-up keeps subtitles, retries after 429 / 5xx, lag. */
class Pipeline33Test {
    private inner class Backend33 : Backend {
        val transcribes = AtomicInteger()
        val translates = Collections.synchronizedList(ArrayList<String>())
        @Volatile var text: (Int) -> String = { "s" + ('a' + it) }
        @Volatile var transcribeError: ((Int, Int) -> Exception?)? = null // (recording, attempt)
        @Volatile var translateError: ((String, Int) -> Exception?)? = null // (text, attempt)
        private val attempts = Collections.synchronizedMap(HashMap<String, Int>())
        override fun transcribe(wav: ByteArray, langHint: String?, previousWords: String?): Transcript {
            val n = Pcm.sample(wav, 44)
            transcribes.incrementAndGet()
            val a = attempts.merge("t$n", 1, Int::plus)!!
            transcribeError?.invoke(n, a)?.let { throw it }
            return Transcript(text(n), "english", null, null)
        }
        override fun translate(text: String, srcLang: String, context: List<Pair<String, String>>, cancel: CancelToken): String {
            translates.add(text)
            val a = attempts.merge("x$text", 1, Int::plus)!!
            translateError?.invoke(text, a)?.let { throw it }
            return "ខ្មែរ $text"
        }
    }

    private inner class Voice33 : Voice {
        val spoken = Collections.synchronizedList(ArrayList<String>())
        @Volatile var gate: CountDownLatch? = null
        private val engine = object : VoiceEngine {
            override val name = "fake"
            override fun prepare(text: String, rate: Double): Any = text
            override fun play(prepared: Any, cancel: CancelToken) {}
        }
        override fun prepare(text: String, rate: Double) = Voice.Prepared(engine, text)
        override fun play(p: Voice.Prepared, cancel: CancelToken) {
            spoken.add(p.data as String)
            val g = gate
            val end = System.currentTimeMillis() + 5000
            while (g != null && g.count > 0 && !cancel.cancelled && System.currentTimeMillis() < end) Thread.sleep(2)
        }
    }

    private val log = Collections.synchronizedList(ArrayList<String>())
    private val events = object : Pipeline.Events {
        override fun onTranslated(id: Int, khmer: String) { log.add("km $id") }
        override fun onTranslateFailed(id: Int, source: String) { log.add("failed $id") }
        override fun onAudioSkipped(id: Int, reason: String) { log.add("skip $id $reason") }
        override fun onRetrying() { log.add("retrying") }
        override fun onOnline(online: Boolean) { log.add("online $online") }
        override fun onFatal(e: ApiException) { log.add("fatal ${e.code}") }
    }
    private fun of(prefix: String) = synchronized(log) { log.filter { it.startsWith(prefix) } }

    private val backend = Backend33()
    private var now = 0L
    private var pipe: Pipeline? = null
    private fun pipeline(voice: Voice) = Pipeline(backend, voice, events,
        Pipeline.Options(retryDelayMs = 5, retry = RetryPolicy(baseDelayMs = 5, maxWaitMs = 50), polish = false), clock = { now }).also { pipe = it }

    @After fun tearDown() { pipe?.close() }

    private fun rec(n: Int) = ByteArray(32000).also { it[0] = n.toByte() }
    private fun waitFor(what: String, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + 5000
        while (!cond()) { if (System.currentTimeMillis() > end) fail("timed out: $what; log=$log"); Thread.sleep(3) }
    }

    @Test fun aRepeatedSentenceIsShownButNotSpokenAgain() {
        val voice = Voice33()
        val p = pipeline(voice)
        backend.text = { n -> if (n == 1 || n == 2) "Thank you." else "word ${'a' + n}" }
        for (n in 0 until 4) { p.submit(rec(n)); waitFor("km $n") { of("km").size == n + 1 } }
        waitFor("spoken") { voice.spoken.size == 3 }
        assertEquals(listOf("ខ្មែរ word a", "ខ្មែរ Thank you.", "ខ្មែរ word d"), voice.spoken.toList())
        assertEquals(listOf("skip 2 duplicate"), of("skip")) // reported, and its subtitle came through onTranslated
        assertEquals(4, of("km").size)
    }

    @Test fun replayIsNeverTreatedAsARepeat() {
        val voice = Voice33()
        val p = pipeline(voice)
        p.submit(rec(0)); waitFor("first") { voice.spoken.size == 1 }
        assertTrue(p.replay()); assertTrue(p.replay())
        waitFor("replays") { voice.spoken.size == 3 }
        assertTrue(of("skip").isEmpty())
    }

    @Test fun repeatsAfterEightSecondsOrAfterANewVideoAreSpoken() {
        val voice = Voice33()
        val p = pipeline(voice)
        backend.text = { "Hello there" }
        p.submit(rec(0)); waitFor("1") { voice.spoken.size == 1 }
        now += 9_000
        p.submit(rec(1)); waitFor("2") { voice.spoken.size == 2 }
        p.transition()
        p.submit(rec(2)); waitFor("3") { voice.spoken.size == 3 }
        assertTrue(of("skip").none { it.endsWith("duplicate") })
    }

    @Test fun catchUpDropsTheWaitingAudioButNoSubtitle() {
        val voice = Voice33(); voice.gate = CountDownLatch(1)
        val p = pipeline(voice)
        for (n in 0 until 4) { p.submit(rec(n)); waitFor("km $n") { of("km").size == n + 1 } }
        waitFor("speaking") { voice.spoken.size == 1 }
        assertTrue(p.speechLagMs() > 0)
        p.catchUp()
        assertEquals(listOf("skip 1 catch_up", "skip 2 catch_up", "skip 3 catch_up"), of("skip"))
        // recognition and translation carry on: the next sentence is shown and spoken
        voice.gate = null
        p.submit(rec(4)); waitFor("km 4") { of("km").size == 5 }
        waitFor("spoken 4") { voice.spoken.size == 2 }
        assertEquals("ខ្មែរ se", voice.spoken[1])
    }

    @Test fun pauseDropsAreReportedAsPauseNotAsSkips() {
        val voice = Voice33(); voice.gate = CountDownLatch(1)
        val p = pipeline(voice)
        for (n in 0 until 3) { p.submit(rec(n)); waitFor("km $n") { of("km").size == n + 1 } }
        waitFor("speaking") { voice.spoken.size == 1 }
        p.silence()
        assertEquals(listOf("skip 1 pause", "skip 2 pause"), of("skip"))
    }

    @Test fun translateRetriesTwiceAfter429ThenShowsTheSource() {
        val voice = Voice33()
        val p = pipeline(voice)
        backend.translateError = { _, a -> if (a <= 2) ApiException(429, "http_429", retryAfterMs = 20) else null }
        p.submit(rec(0)); waitFor("km") { of("km").size == 1 }
        assertEquals(3, backend.translates.size)
        assertEquals(2, of("retrying").size)

        backend.translateError = { _, _ -> ApiException(503, "http_503") }
        p.submit(rec(1)); waitFor("failed") { of("failed").size == 1 }
        assertEquals(3 + 3, backend.translates.size) // at most two retries
        assertTrue(of("fatal").isEmpty())
    }

    @Test fun aRecordingIsTranscribedAtMostTwice() {
        val voice = Voice33()
        val p = pipeline(voice)
        backend.transcribeError = { _, a -> if (a == 1) IOException("connection reset") else null }
        p.submit(rec(0)); waitFor("km") { of("km").size == 1 }
        assertEquals(2, backend.transcribes.get())

        backend.transcribeError = { _, _ -> IOException("connection reset") }
        p.submit(rec(1)); waitFor("offline") { of("online false").isNotEmpty() }
        Thread.sleep(50)
        assertEquals(4, backend.transcribes.get()) // recording 1 was sent twice, never a third time

        backend.transcribeError = null
        now += 60_000 // the back-off is over: the next recording probes the connection
        backend.transcribeError = { n, _ -> if (n == 2) ApiException(503, "http_503") else null }
        p.submit(rec(2)); Thread.sleep(80)
        assertEquals(5, backend.transcribes.get()) // a server refusal is not repeated at once
    }

    @Test fun aFatalRefusalIsNotRetried() {
        val voice = Voice33()
        val p = pipeline(voice)
        backend.translateError = { _, _ -> ApiException(402, "free_exhausted") }
        p.submit(rec(0)); waitFor("fatal") { of("fatal").isNotEmpty() }
        assertEquals(1, backend.translates.size)
        assertTrue(of("retrying").isEmpty())
    }
}
