package com.chandyhack.khmerlive.core

import org.junit.After
import org.junit.Assert.*
import org.junit.Test
import java.util.Collections
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/** SpeechQueue on its own: order, dropping the oldest, replay first, stopping, real audio length. */
class SpeechQueueTest {
    private inner class GateVoice(val durationOf: (String) -> Long? = { null }) : Voice {
        val spoken = Collections.synchronizedList(ArrayList<String>())
        val cancelled = Collections.synchronizedList(ArrayList<String>())
        /** while set, the sentence being spoken does not finish */
        @Volatile var gate: CountDownLatch? = null
        private val engine = object : VoiceEngine {
            override val name = "fake"
            override fun prepare(text: String, rate: Double): Any = text
            override fun play(prepared: Any, cancel: CancelToken) {}
        }
        override fun prepare(text: String, rate: Double) = Voice.Prepared(engine, text, durationOf(text))
        override fun play(p: Voice.Prepared, cancel: CancelToken) {
            val t = p.data as String
            spoken.add(t)
            val g = gate
            val end = System.currentTimeMillis() + 5000
            while (g != null && g.count > 0 && !cancel.cancelled && System.currentTimeMillis() < end) Thread.sleep(2)
            if (cancel.cancelled) cancelled.add(t)
        }
    }

    private val skips = Collections.synchronizedList(ArrayList<String>())
    private var q: SpeechQueue? = null
    private var now = 0L

    private fun queue(voice: Voice, drop: Boolean = true, policy: BacklogPolicy = BacklogPolicy()) =
        SpeechQueue(voice, policy, { 1.0 }, { drop }, onSkip = { id, why -> skips.add("$id $why") }, onSpeaking = {}, clock = { now }).also { q = it }

    @After fun tearDown() { q?.close() }

    private fun waitFor(what: String, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + 5000
        while (!cond()) { if (System.currentTimeMillis() > end) fail("timed out: $what"); Thread.sleep(2) }
    }

    @Test fun speaksInOrderEachOnce() {
        val v = GateVoice()
        val q = queue(v)
        for (i in 0 until 6) q.enqueue(i, "s$i")
        waitFor("six") { v.spoken.size == 6 }
        Thread.sleep(30)
        assertEquals((0 until 6).map { "s$it" }, v.spoken.toList())
        assertTrue(skips.isEmpty())
    }

    @Test fun farBehindDropsTheOldestWaitingButNeverTheNewestOrTheOneSpeaking() {
        val v = GateVoice(); v.gate = CountDownLatch(1)
        // every sentence "lasts" 5 s; more than 14 s waiting → drop
        val q = queue(v, policy = BacklogPolicy())
        val long = "x".repeat(77) // 77 × 65 ms ≈ 5 s
        q.enqueue(0, long + "0")
        waitFor("first speaking") { v.spoken.size == 1 }
        for (i in 1..4) q.enqueue(i, long + i)
        // 5 s speaking + two waiting would be over 14 s: each new sentence pushes the oldest waiting one out
        assertEquals(listOf("1 catch_up", "2 catch_up", "3 catch_up"), skips.toList())
        v.gate!!.countDown()
        waitFor("rest") { v.spoken.size == 2 }
        Thread.sleep(30)
        assertEquals(listOf(long + "0", long + "4"), v.spoken.toList())
    }

    @Test fun nothingIsDroppedWhenDroppingIsNotAllowed() {
        val v = GateVoice(); v.gate = CountDownLatch(1)
        val q = queue(v, drop = false)
        val long = "x".repeat(77)
        for (i in 0..4) q.enqueue(i, long + i)
        assertTrue(skips.isEmpty())
        v.gate!!.countDown()
        waitFor("all") { v.spoken.size == 5 }
    }

    @Test fun replayGoesFirstAfterTheSentenceBeingSpoken() {
        val v = GateVoice(); v.gate = CountDownLatch(1)
        val q = queue(v)
        q.enqueue(0, "a"); waitFor("a") { v.spoken.size == 1 }
        q.enqueue(1, "b"); q.enqueue(2, "c")
        q.enqueueNext(-1, "again")
        v.gate!!.countDown()
        waitFor("all") { v.spoken.size == 4 }
        assertEquals(listOf("a", "again", "b", "c"), v.spoken.toList())
        assertTrue(v.cancelled.isEmpty()) // "a" was not cut off
    }

    @Test fun stopNowCutsTheCurrentSentenceAndForgetsTheRest() {
        val v = GateVoice(); v.gate = CountDownLatch(1)
        val q = queue(v)
        q.enqueue(0, "a"); waitFor("a") { v.spoken.size == 1 }
        q.enqueue(1, "b"); q.enqueue(2, "c")
        q.stopNow()
        waitFor("a cancelled") { v.cancelled.size == 1 }
        Thread.sleep(40)
        assertEquals(listOf("a"), v.spoken.toList())
        assertEquals(0L, q.lagMs())
        q.enqueue(3, "d") // still usable afterwards
        waitFor("d") { v.spoken.size == 2 }
    }

    @Test fun clearWaitingReportsWhatWillNotBeSpoken() {
        val v = GateVoice(); v.gate = CountDownLatch(1)
        val q = queue(v)
        q.enqueue(0, "a"); waitFor("a") { v.spoken.size == 1 }
        q.enqueue(1, "b"); q.enqueue(2, "c")
        q.clearWaiting("catch_up")
        assertEquals(listOf("1 catch_up", "2 catch_up"), skips.toList())
        assertEquals(0, q.waitingCount())
    }

    @Test fun lagUsesTheRealAudioLengthOnceKnownAndCountsDownWhileSpeaking() {
        val v = GateVoice { t -> if (t.startsWith("real")) 1_000L else null }; v.gate = CountDownLatch(1)
        val q = queue(v, policy = BacklogPolicy(hardMs = 1_000_000))
        val text = "real" + "x".repeat(96) // estimate: 100 chars × 65 ms = 6.5 s; real audio: 1 s
        q.enqueue(0, text)
        waitFor("speaking") { v.spoken.size == 1 }
        assertEquals(1_000L, q.lagMs())
        now += 400
        assertEquals(600L, q.lagMs()) // what is left of the sentence being spoken
        q.enqueue(1, "y".repeat(100)) // engine does not know the length: estimate 6.5 s until prepared
        waitFor("second prepared") { q.lagMs() in 6_000L..7_200L }
        now += 5_000
        assertEquals(6_500L, q.lagMs()) // the first one is over its length: counts 0
    }

    @Test fun holdStopsTheVoiceUntilReleased() {
        val v = GateVoice(); v.gate = CountDownLatch(1)
        val q = queue(v)
        q.enqueue(0, "a"); waitFor("a") { v.spoken.size == 1 }
        q.hold(true)
        waitFor("a cut") { v.cancelled.size == 1 }
        v.gate = null
        q.enqueue(1, "b")
        Thread.sleep(60)
        assertEquals(listOf("a"), v.spoken.toList()) // nothing new while held
        q.hold(false)
        waitFor("b") { v.spoken.size == 2 }
        assertEquals("b", v.spoken[1])
    }
}
