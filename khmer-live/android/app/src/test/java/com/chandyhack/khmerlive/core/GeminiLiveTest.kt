package com.chandyhack.khmerlive.core

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Base64

/**
 * 3.5: Gemini Live wire format, subtitle assembly and the reconnecting session — against a FAKE socket and a
 * fake token source. Pure JVM. Nothing here talks to Google: these tests prove the app's own logic only.
 */
class GeminiLiveTest {
    private class ManualLoop : LiveLoop {
        var now = 0L
        private val tasks = ArrayList<Triple<Long, Int, () -> Unit>>()
        private var seq = 0
        override fun post(fn: () -> Unit) { tasks.add(Triple(now, seq++, fn)) }
        override fun postDelayed(ms: Long, fn: () -> Unit): () -> Unit { val t = Triple(now + ms, seq++, fn); tasks.add(t); return { tasks.remove(t) } }
        /** runs everything due until [until] */
        fun run(until: Long = now) {
            while (true) {
                val t = tasks.filter { it.first <= until }.minWithOrNull(compareBy({ it.first }, { it.second })) ?: break
                tasks.remove(t); now = maxOf(now, t.first); t.third()
            }
            now = maxOf(now, until)
        }
    }
    private class FakeSocket(val url: String, val l: LiveSocketListener) : LiveSocket {
        val sent = ArrayList<String>(); var closed = false
        override fun send(text: String) { sent.add(text) }
        override fun close() { closed = true }
        fun audioFrames(): List<Int> = sent.filter { it.contains("realtimeInput") }.map { Base64.getDecoder().decode(JSONObject(it).getJSONObject("realtimeInput").getJSONObject("audio").getString("data"))[0].toInt() }
    }
    private class Rig(val resumption: Boolean = true, val urls: List<String> = listOf("wss://a/Constrained", "wss://a/Plain")) {
        val loop = ManualLoop()
        val sockets = ArrayList<FakeSocket>()
        val grants = ArrayList<Pair<String, Boolean>>()
        val events = ArrayList<String>()
        var stop: Triple<LiveStop, Long, String>? = null
        var grantError: Exception? = null
        var online = true
        val session = LiveSession({ h, r ->
            grantError?.let { throw it }
            grants.add(h to r)
            LiveGrant("tok${grants.size}", urls, "{\"model\":\"models/gemini-4-live-translate\"}", "gemini-4-live-translate", "Kore", 1800, resumption)
        }, { url, l -> FakeSocket(url, l).also { sockets.add(it) } }, loop, object : LiveSession.Events {
            override fun onEvent(e: LiveEvent) { events.add(e.javaClass.simpleName) }
            override fun onState(state: String) { events.add("state:$state") }
            override fun onStop(why: LiveStop, resetAt: Long, detail: String) { stop = Triple(why, resetAt, detail) }
        }, { loop.now }, { online })
        fun frame(tag: Int) = ByteArray(3200).also { it[0] = tag.toByte() }
        fun ready(i: Int = sockets.size - 1) { sockets[i].l.onOpen(); sockets[i].l.onMessage("{\"setupComplete\":{}}"); loop.run() }
    }

    @Test fun parsesEveryServerMessageTheEngineUses() {
        val audio = Base64.getEncoder().encodeToString(byteArrayOf(1, 2, 3, 4))
        val ev = GeminiProtocol.parse("""{"serverContent":{"inputTranscription":{"text":"Bonsoir","languageCode":"fr-FR"},"modelTurn":{"parts":[{"inlineData":{"mimeType":"audio/pcm;rate=24000","data":"$audio"}}]},"outputTranscription":{"text":"សួស្តី"},"turnComplete":true},"usageMetadata":{"totalTokenCount":321}}""")
        assertEquals(listOf("Input", "Audio", "Output", "Turn", "Usage"), ev.map { it.javaClass.simpleName })
        assertEquals("fr-FR", (ev[0] as LiveEvent.Input).lang); assertEquals(4, (ev[1] as LiveEvent.Audio).pcm.size); assertEquals(321, (ev[4] as LiveEvent.Usage).totalTokens)
        assertTrue(GeminiProtocol.parse("{\"setupComplete\":{}}")[0] is LiveEvent.Ready)
        assertEquals(5000, (GeminiProtocol.parse("{\"goAway\":{\"timeLeft\":\"5s\"}}")[0] as LiveEvent.GoAway).ms)
        assertEquals("h1", (GeminiProtocol.parse("{\"sessionResumptionUpdate\":{\"newHandle\":\"h1\",\"resumable\":true}}")[0] as LiveEvent.Handle).handle)
        assertTrue(GeminiProtocol.parse("{\"sessionResumptionUpdate\":{\"newHandle\":\"\",\"resumable\":false}}").isEmpty())
        assertTrue(GeminiProtocol.parse("not json").isEmpty()); assertTrue(GeminiProtocol.parse("{\"somethingNew\":1}").isEmpty())
        assertEquals(4500, GeminiProtocol.durationMs("4.500s"))
    }

    @Test fun clientMessagesHaveTheDocumentedShapeAndTheTokenGoesInTheAddressOnly() {
        val a = JSONObject(GeminiProtocol.audioMessage(byteArrayOf(9, 8))).getJSONObject("realtimeInput").getJSONObject("audio")
        assertEquals("audio/pcm;rate=16000", a.getString("mimeType")); assertEquals("CQg=", a.getString("data"))
        assertEquals("models/x", JSONObject(GeminiProtocol.setupMessage("{\"model\":\"models/x\"}")).getJSONObject("setup").getString("model"))
        assertEquals("wss://h/p?access_token=a%2Fb", GeminiProtocol.wsAddress("wss://h/p", "a/b"))
        assertTrue(GeminiProtocol.looksLikeQuota("RESOURCE_EXHAUSTED: quota")); assertFalse(GeminiProtocol.looksLikeQuota("going away"))
    }

    @Test fun subtitlesAreNumberedOnceAndCutAtSentenceEndsOrTurns() {
        val out = ArrayList<String>()
        val a = TranscriptAssembler(firstId = 1, minChars = 10) { id, src, km, _, done -> out.add("$id|$src|$km|$done") }
        a.input("Good evening", "en", 0); a.output("សួស្តី", 100)
        assertEquals("1|Good evening|សួស្តី|false", out.last()); assertEquals(1, a.currentId)
        a.output("លោកអ្នកទាំងអស់គ្នា។", 200) // a sentence end, long enough: the line is closed
        assertTrue(out.last().endsWith("|true")); assertEquals(2, a.currentId)
        a.cut(); assertEquals(1, out.count { it.endsWith("|true") }) // nothing open: no second "done" for the same line
        a.output("បន្ត", 300); a.cut()
        assertEquals("2||បន្ត|true", out.last())
        assertEquals(listOf(1, 2), out.filter { it.endsWith("|true") }.map { it.substringBefore('|').toInt() })
    }

    @Test fun soundHeardBeforeTheConnectionIsReadyIsSentOnceInOrder() {
        val r = Rig()
        r.session.start(); r.session.sendAudio(r.frame(1)); r.session.sendAudio(r.frame(2)); r.loop.run()
        assertEquals("wss://a/Constrained?access_token=tok1", r.sockets[0].url)
        assertTrue(r.sockets[0].sent.isEmpty())
        r.ready()
        assertTrue(r.sockets[0].sent[0].contains("\"setup\""))
        r.session.sendAudio(r.frame(3)); r.loop.run()
        assertEquals(listOf(1, 2, 3), r.sockets[0].audioFrames())
        assertEquals("live", r.session.stats.state)
    }

    @Test fun aGoAwayReplacesTheConnectionAtAQuietMomentWithoutLosingOrRepeatingSound() {
        val r = Rig()
        r.session.start(); r.loop.run(); r.ready()
        r.sockets[0].l.onMessage("{\"sessionResumptionUpdate\":{\"newHandle\":\"H1\",\"resumable\":true}}")
        r.session.sendAudio(r.frame(1)); r.loop.run()
        r.sockets[0].l.onMessage("{\"goAway\":{\"timeLeft\":\"10s\"}}"); r.loop.run()
        r.session.sendAudio(r.frame(2)); r.session.sendAudio(r.frame(3)); r.loop.run() // heard while the old connection finishes
        assertEquals(listOf(1), r.sockets[0].audioFrames())
        r.sockets[0].l.onMessage("{\"serverContent\":{\"turnComplete\":true}}"); r.loop.run() // quiet moment: replace now
        assertTrue(r.sockets[0].closed); assertEquals(2, r.sockets.size)
        // 3.6.1: a goAway means Google is ending this session (its time limit): a NEW single-use token and a new session
        assertEquals("" to true, r.grants[1])
        assertEquals("wss://a/Constrained?access_token=tok2", r.sockets[1].url)
        r.ready()
        assertEquals(listOf(2, 3), r.sockets[1].audioFrames())
        assertEquals(1, r.session.stats.reconnections); assertEquals(0, r.session.stats.droppedMs)
        // the old socket's late close changes nothing
        r.sockets[0].l.onClosed(1000, ""); r.loop.run()
        assertEquals(2, r.sockets.size); assertNull(r.stop)
    }

    @Test fun withoutAQuietMomentTheConnectionIsReplacedBeforeTheDeadline() {
        val r = Rig()
        r.session.start(); r.loop.run(); r.ready()
        r.sockets[0].l.onMessage("{\"goAway\":{\"timeLeft\":\"3s\"}}"); r.loop.run()
        r.loop.run(r.loop.now + 1400); assertEquals(1, r.sockets.size)
        r.loop.run(r.loop.now + 200); assertEquals(2, r.sockets.size)
    }

    @Test fun resumptionThatGoogleRejectsIsDroppedThenTheSecondAddressIsTried() {
        val r = Rig()
        r.session.start(); r.loop.run()
        r.sockets[0].l.onOpen(); r.sockets[0].l.onClosed(1007, "unknown field"); r.loop.run() // refused during setup
        assertEquals("" to false, r.grants[1]); assertEquals("rejected", r.session.stats.resumption)
        assertEquals("wss://a/Constrained?access_token=tok2", r.sockets[1].url)
        r.sockets[1].l.onClosed(0, "HTTP 404 Not Found"); r.loop.run() // this address does not exist: try the documented plain one
        assertEquals("wss://a/Plain?access_token=tok3", r.sockets[2].url)
        r.ready()
        assertEquals("live", r.session.stats.state); assertNull(r.stop)
    }

    @Test fun aQuotaRefusalStopsTheEngineAndNothingElseIsTried() {
        val r = Rig()
        r.session.start(); r.loop.run(); r.ready()
        r.loop.run(r.loop.now + 60_000)
        r.sockets[0].l.onClosed(1011, "RESOURCE_EXHAUSTED: quota exceeded"); r.loop.run(r.loop.now + 10_000)
        assertEquals(LiveStop.QUOTA, r.stop!!.first); assertEquals(1, r.sockets.size); assertEquals("stopped", r.session.stats.state)

        val s = Rig(); s.grantError = ApiException(402, "free_exhausted", 1234)
        s.session.start(); s.loop.run(s.loop.now + 10_000)
        assertEquals(LiveStop.QUOTA, s.stop!!.first); assertEquals(1234L, s.stop!!.second); assertTrue(s.sockets.isEmpty())
        val n = Rig(); n.grantError = ApiException(403, "not_approved")
        n.session.start(); n.loop.run(); assertEquals(LiveStop.NOT_APPROVED, n.stop!!.first)
        val u = Rig(); u.grantError = ApiException(503, "provider_unavailable")
        u.session.start(); u.loop.run(); assertEquals(LiveStop.UNAVAILABLE, u.stop!!.first)
    }

    @Test fun threeFailedConnectionsInARowStopTheEngineAndANormalEndReconnects() {
        val r = Rig(resumption = false, urls = listOf("wss://a/Only"))
        r.session.start(); r.loop.run()
        for (i in 0..2) { r.sockets[i].l.onClosed(0, "HTTP 503"); r.loop.run(r.loop.now + 2000) }
        assertEquals(LiveStop.UNAVAILABLE, r.stop!!.first); assertEquals(3, r.sockets.size)

        val ok = Rig(resumption = false)
        ok.session.start(); ok.loop.run(); ok.ready()
        repeat(60) { ok.session.sendAudio(ok.frame(1)); ok.loop.run(ok.loop.now + 10_000) } // ten minutes of sound, then Google ends the connection
        ok.sockets[0].l.onClosed(1000, ""); ok.loop.run()
        assertEquals(2, ok.sockets.size); assertEquals(1, ok.session.stats.reconnections); assertNull(ok.stop)
        ok.session.close(); ok.loop.run(); ok.session.sendAudio(ok.frame(1)); ok.loop.run()
        assertTrue(ok.sockets[1].closed); assertTrue(ok.sockets[1].audioFrames().isEmpty())
    }

    @Test fun theDelayIsMeasuredFromTheStartOfEachStretchOfSpeech() {
        val d = LiveDelay()
        d.start(0)
        d.frame(1000, true); d.frame(1100, true); d.audio(2600); d.frame(2700, true); d.audio(2800) // one stretch: one sample
        d.frame(3000, false); d.frame(3800, false) // a pause
        d.frame(5000, true); d.audio(5900)
        assertEquals(2, d.samples()); assertEquals(2600, d.firstAudioMs); assertEquals(1600L, d.median())
    }

    // ---- 3.6.1: continuous Live Media. SIMULATED (fake socket, fake clock): Google's real limits were not exercised ----

    private fun Rig.soundFor(seconds: Int, step: Int = 5) { var t = 0; while (t < seconds) { session.sendAudio(frame(1)); loop.run(loop.now + step * 1000L); t += step } }

    @Test fun hiccupsSpreadOverALongSessionNeverAddUpToAStop() {
        val r = Rig(resumption = false)
        r.session.start(); r.loop.run(); r.ready()
        repeat(6) {
            r.soundFor(60)
            r.sockets.last().l.onClosed(1011, "internal error"); r.loop.run(r.loop.now + 2000); r.ready()
        }
        assertNull(r.stop); assertEquals("live", r.session.stats.state)
        assertTrue(r.session.stats.recoveries >= 6)
    }

    @Test fun noNetworkIsWaitedOutAndNeverEndsTheEngine() {
        val r = Rig(); r.grantError = java.io.IOException("no route")
        r.session.start(); r.loop.run(r.loop.now + 10 * 60_000)
        // 4.1.1: the phone has a network but the token request got no answer: the SERVER is unreachable, not "no internet"
        assertNull(r.stop); assertTrue(r.sockets.isEmpty()); assertEquals("unreachable", r.session.stats.state)
        r.online = false; r.loop.run(r.loop.now + 60_000)
        assertNull(r.stop); assertEquals("offline", r.session.stats.state)
        r.online = true
        r.grantError = null; r.loop.run(r.loop.now + 16_000); r.ready()
        assertEquals("live", r.session.stats.state); assertNull(r.stop)
        assertTrue(r.session.stats.outages >= 1)
    }

    @Test fun aTokenRateLimitIsWaitedOutAsAskedAndNeverCountedAsAFailure() {
        // 4.1.1: a 429 for the token (or a provider's per-minute limit) used to count as one of three failures → Standard
        val r = Rig(); r.grantError = ApiException(429, "rate_limited", 0, "", 20_000)
        r.session.start(); r.loop.run()
        assertEquals("waiting", r.session.stats.state)
        r.loop.run(r.loop.now + 19_000); assertTrue(r.grants.isEmpty())
        repeat(5) { r.loop.run(r.loop.now + 21_000) } // five more refusals in a row: still not a stop
        assertNull(r.stop)
        r.grantError = null; r.loop.run(r.loop.now + 21_000); r.ready()
        assertEquals("live", r.session.stats.state); assertNull(r.stop)
    }

    @Test fun aConnectionThatFailsWithoutNetworkWaitsButGoogleRefusingWhileOnlineCounts() {
        val r = Rig(resumption = false)
        r.session.start(); r.loop.run(); r.online = false
        repeat(6) { val n = r.sockets.size; r.sockets.last().l.onClosed(0, "java.net.UnknownHostException"); while (r.sockets.size == n) r.loop.run(r.loop.now + 1000) }
        r.loop.run(r.loop.now + 30_000) // a setup that never answers while offline is not a failure either
        assertNull(r.stop); assertEquals("offline", r.session.stats.state)
        r.online = true; val n = r.sockets.size; while (r.sockets.size == n) r.loop.run(r.loop.now + 1000); r.ready()
        assertEquals("live", r.session.stats.state)
        var i = 0
        while (r.stop == null && i++ < 6) { r.sockets.last().l.onClosed(0, "java.net.ConnectException"); r.loop.run(r.loop.now + 3000) }
        assertEquals(LiveStop.UNAVAILABLE, r.stop!!.first) // Gemini unreachable while the phone is online → Standard
    }

    @Test fun googleClosingAnIdleSessionWaitsForSoundThenOpensANewSession() {
        val r = Rig()
        r.session.start(); r.loop.run(); r.ready()
        r.sockets[0].l.onMessage("{\"sessionResumptionUpdate\":{\"newHandle\":\"H1\",\"resumable\":true}}")
        r.session.sendAudio(r.frame(1)); r.loop.run(r.loop.now + 120_000)
        r.sockets[0].l.onClosed(1008, "inactivity"); r.loop.run(r.loop.now + 10 * 60_000)
        assertEquals(1, r.sockets.size); assertNull(r.stop); assertTrue("state:idle" in r.events)
        r.session.sendAudio(r.frame(7)); r.loop.run()
        assertEquals(2, r.sockets.size); assertEquals("" to true, r.grants[1]) // new session, not the expired handle
        r.ready(); assertEquals(listOf(7), r.sockets[1].audioFrames())
    }

    @Test fun aResumedSessionThatGoogleRefusesIsReplacedByANewSession() {
        val r = Rig()
        r.session.start(); r.loop.run(); r.ready()
        r.sockets[0].l.onMessage("{\"sessionResumptionUpdate\":{\"newHandle\":\"H1\",\"resumable\":true}}")
        r.soundFor(60)
        r.sockets[0].l.onClosed(1000, ""); r.loop.run()
        assertEquals("H1" to true, r.grants[1])
        r.sockets[1].l.onOpen(); r.sockets[1].l.onClosed(1011, "session not found"); r.loop.run()
        assertEquals("" to true, r.grants[2]); r.ready()
        assertNull(r.stop); assertTrue(r.session.stats.freshSessions >= 1)
    }

    @Test fun aSessionAtGooglesTimeLimitIsNotResumedButStartedAfresh() {
        val r = Rig()
        r.session.start(); r.loop.run(); r.ready()
        r.sockets[0].l.onMessage("{\"sessionResumptionUpdate\":{\"newHandle\":\"H1\",\"resumable\":true}}")
        r.soundFor(LiveSession.SESSION_LIMIT_MS.toInt() / 1000 + 60, step = 30)
        r.sockets[0].l.onClosed(1000, ""); r.loop.run()
        assertEquals("" to true, r.grants[1]); r.ready(); assertNull(r.stop)
    }

    /** SIMULATED four-hour film: a goAway every 10 minutes, drops every 37 minutes, a 2-minute outage, a 20-minute silence. */
    @Test fun simulatedFourHourSessionNeverStops() {
        val r = Rig()
        r.session.start(); r.loop.run(); r.ready()
        var sent = 0; var opened = 1; val hour = 3600
        for (sec in 1..4 * hour) {
            val silent = sec > 3 * hour && sec < 3 * hour + 1200
            val outage = sec > 2 * hour && sec < 2 * hour + 120
            r.online = !outage; r.grantError = if (outage) java.io.IOException("offline") else null
            if (!silent) { r.session.sendAudio(r.frame(sec % 120)); sent++ }
            val cur = r.sockets.last()
            val live = r.session.stats.state == "live"
            if (sec % 600 == 0 && live) cur.l.onMessage("{\"goAway\":{\"timeLeft\":\"50s\"}}")
            if (sec % 600 == 5 && live) cur.l.onMessage("{\"serverContent\":{\"turnComplete\":true}}")
            if (sec % (37 * 60) == 0 && live) cur.l.onClosed(1006, "")
            if (sec == 2 * hour + 1) cur.l.onClosed(0, "java.net.SocketException")
            if (sec == 3 * hour + 200) cur.l.onClosed(1008, "inactivity")
            r.loop.run(r.loop.now + 1000)
            if (r.sockets.size > opened) { opened = r.sockets.size; if (!outage) r.ready() else r.sockets.last().l.onClosed(0, "java.net.UnknownHostException") }
        }
        assertNull(r.stop); assertEquals("live", r.session.stats.state)
        assertTrue(r.session.stats.reconnections > 20); assertTrue(r.session.stats.outages >= 1)
        val delivered = r.sockets.sumOf { it.audioFrames().size }
        assertTrue("delivered $delivered of $sent", sent - delivered < 200 && delivered <= sent)
    }
}
