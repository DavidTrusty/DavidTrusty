package com.chandyhack.khmerlive.core

import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import java.io.IOException
import java.net.ConnectException
import java.net.SocketTimeoutException
import java.net.UnknownHostException
import java.util.Collections
import java.util.concurrent.atomic.AtomicInteger

/**
 * 4.1.1 REGRESSION — "No internet" six seconds into a Standard Live Media session while the phone was online, and
 * sessions that stopped by themselves. Until 4.1.0 every failed recognition (a provider's 500, a 502 from the server,
 * a timeout, a PHP warning instead of JSON) was reported as "no internet", and a session whose Start met a server or
 * provider failure stopped after 5 minutes. SIMULATED: scripted backend, scripted network facts, fake clock — no real
 * provider, no real network, no device.
 */
class Connectivity411Test {
    // ---- the classifier -------------------------------------------------------------------------------------------

    @Test fun httpFailuresWhileOnlineAreNeverCalledNoInternet() {
        val online = { e: Throwable -> NetCause.classify(e, networkValidated = true, serverReachable = true) }
        val cases = mapOf(
            ApiException.from(500, "<html>Internal Server Error</html>") to NetCause.SERVER,
            ApiException.from(502, """{"error":"stt_failed","message":"HTTP 500","cause":"provider_error"}""") to NetCause.PROVIDER,
            ApiException.from(503, """{"error":"provider_unavailable","cause":"provider_error","resetAt":1,"retryAfter":30}""") to NetCause.PROVIDER,
            ApiException.from(504, "") to NetCause.SERVER,
            ApiException.from(429, """{"error":"rate_limited","retryAfter":20}""") to NetCause.RATE_LIMIT,
            ApiException.from(401, """{"error":"unauthorized"}""") to NetCause.AUTH,
            ApiException.from(402, """{"error":"free_exhausted","resetAt":${System.currentTimeMillis() / 1000 + 6 * 3600}}""") to NetCause.QUOTA,
            ApiException.from(403, """{"error":"not_approved"}""") to NetCause.NOT_APPROVED,
            BadAnswerException("the server did not answer with JSON (HTTP 200)") to NetCause.SERVER,
            TranslateException("translation was cut off") to NetCause.SERVER,
            SocketTimeoutException("timeout") to NetCause.SERVER, // the ping answers: this request was slow, not the internet
        )
        for ((e, want) in cases) {
            assertEquals(e.toString(), want, online(e))
            assertTrue("never OFFLINE while online: $e", online(e) != NetCause.OFFLINE)
        }
    }

    @Test fun noInternetOnlyWhenAndroidAndThePingBothSaySo() {
        val io = IOException("no route")
        assertEquals(NetCause.OFFLINE, NetCause.classify(io, networkValidated = false, serverReachable = false))
        assertEquals(NetCause.OFFLINE, NetCause.classify(UnknownHostException("live.chandyhack.com"), false, false))
        // Android validated the network but the server does not answer: the server, not the internet
        assertEquals(NetCause.UNREACHABLE, NetCause.classify(ConnectException("refused"), true, false))
        assertEquals(NetCause.UNREACHABLE, NetCause.classify(UnknownHostException("x"), true, false))
        // Android's check failed (some networks block it) but the server answers: never "no internet"
        assertEquals(NetCause.SERVER, NetCause.classify(io, false, true))
        // nothing known (unit tests, very old devices): not claimed offline either
        assertEquals(NetCause.UNREACHABLE, NetCause.classify(io))
    }

    @Test fun onlyRealStopsEndASession() {
        val stops = NetCause.values().filter { it.stops }.toSet()
        assertEquals(setOf(NetCause.QUOTA, NetCause.AUTH, NetCause.NOT_APPROVED, NetCause.CONFIG), stops)
        // provider_unavailable with a time = an outage that passes (wait); without one = not set up on the server (stop)
        assertFalse(ApiException.from(503, """{"error":"provider_unavailable","retryAfter":60}""").fatal)
        assertFalse(ApiException(503, "provider_unavailable", 0, "", 30_000).fatal)
        assertTrue(ApiException.from(503, """{"error":"provider_unavailable","message":"No provider is configured"}""").fatal)
        assertFalse(ApiException.from(500, "").fatal); assertFalse(ApiException.from(502, "").fatal)
        assertTrue(ApiException.from(401, "").fatal)
    }

    @Test fun retryAfterComesFromTheHeaderOrTheBody() {
        val e = ApiException.from(503, """{"error":"provider_unavailable","cause":"provider_error","retryAfter":45}""")
        assertEquals(45_000L, e.retryAfterMs); assertEquals("provider_error", e.serverCause)
        assertEquals(45_000L, NetCause.askedWaitMs(e))
        assertEquals(7_000L, ApiException.from(503, """{"error":"provider_unavailable","retryAfter":45}""", 7_000).retryAfterMs) // the header wins
        assertEquals(ApiException.BRIEF_WAIT_MS, NetCause.askedWaitMs(ApiException(503, "provider_unavailable", 0, "", 3_600_000)))
        assertEquals(0L, NetCause.askedWaitMs(IOException("x")))
    }

    @Test fun thePingIsAskedAtMostOncePerTenSeconds() {
        var t = 0L; val pings = AtomicInteger(); var up = false
        val r = Reachability({ false }, { pings.incrementAndGet(); if (up) 80L else null }, { t })
        assertEquals(NetCause.OFFLINE, r.classify(IOException("x")))
        repeat(20) { r.classify(IOException("x")) }
        assertEquals(1, pings.get())
        up = true; t += 10_000
        assertEquals(NetCause.SERVER, r.classify(IOException("x")))
        assertEquals(2, pings.get()); assertEquals(80L, r.lastPingMs)
        r.invalidate(); r.classify(SocketTimeoutException()); assertEquals(3, pings.get())
        // an HTTP answer never needs the ping
        r.invalidate(); r.classify(ApiException(500, "http_500")); assertEquals(3, pings.get())
    }

    // ---- the pipeline -----------------------------------------------------------------------------------------------

    private inner class Backend : com.chandyhack.khmerlive.core.Backend {
        val calls = AtomicInteger()
        @Volatile var error: ((Int) -> Exception?)? = null
        override fun transcribe(wav: ByteArray, langHint: String?, previousWords: String?): Transcript {
            val n = Pcm.sample(wav, 44); calls.incrementAndGet()
            Thread.sleep(2)
            error?.invoke(n)?.let { throw it }
            return Transcript("s" + ('a' + n), "fr", null, null)
        }
        override fun translate(text: String, srcLang: String, context: List<Pair<String, String>>, cancel: CancelToken) = "ខ្មែរ $text"
    }

    private class Voice1 : Voice {
        val spoken = Collections.synchronizedList(ArrayList<String>())
        private val engine = object : VoiceEngine { override val name = "fake"; override fun prepare(text: String, rate: Double): Any = text; override fun play(prepared: Any, cancel: CancelToken) {} }
        override fun prepare(text: String, rate: Double): Voice.Prepared = Voice.Prepared(engine, text)
        override fun play(p: Voice.Prepared, cancel: CancelToken) { spoken.add(p.data as String) }
    }

    private class Events : Pipeline.Events {
        val log = Collections.synchronizedList(ArrayList<String>())
        override fun onInterrupted(cause: NetCause, untilMs: Long) { log.add("down ${cause.wire} $untilMs") }
        override fun onLimited(untilMs: Long) { log.add("down rate_limit $untilMs") }
        override fun onOnline(online: Boolean) { log.add("online $online") }
        override fun onFatal(e: ApiException) { log.add("fatal ${e.code}") }
        fun of(p: String) = synchronized(log) { log.filter { it.startsWith(p) } }
    }

    private val backend = Backend()
    private val voice = Voice1()
    private val events = Events()
    @Volatile private var now = 0L
    @Volatile private var netValidated: Boolean? = true
    @Volatile private var pingOk = true
    private val reach = Reachability({ netValidated }, { if (pingOk) 50L else null }, { now }, minIntervalMs = 0)
    private var pipe: Pipeline? = null

    private fun pipeline() = Pipeline(backend, voice, events, Pipeline.Options(retryDelayMs = 1, polish = false, dropAllowed = { false }, dedupe = false, classify = { reach.classify(it) }), clock = { now }).also { pipe = it }
    @After fun tearDown() { pipe?.close() }
    private fun rec(n: Int) = ByteArray(32000).also { it[0] = n.toByte() }
    private fun waitFor(what: String, ms: Long = 5000, cond: () -> Boolean) {
        val end = System.currentTimeMillis() + ms
        while (!cond()) { if (System.currentTimeMillis() > end) fail("timed out waiting for $what; log=${events.log}"); Thread.sleep(3) }
    }

    /** The owner's report, step by step: Start, the first recordings 3–6 s in, recognition answers HTTP 500/502/503. */
    @Test fun sixSecondSessionWithWorkingInternetAndAFailingRecogniserSaysServiceTroubleNotNoInternet() {
        for (failure in listOf<Exception>(
            ApiException.from(500, "<br><b>Warning</b>: something in PHP"),
            ApiException.from(502, """{"error":"stt_failed","message":"HTTP 400","cause":"provider_error"}"""),
            ApiException.from(503, """{"error":"provider_unavailable","cause":"provider_error","resetAt":0,"retryAfter":30}"""),
            BadAnswerException("the server did not answer with JSON (HTTP 200)"),
            SocketTimeoutException("read timed out"),
        )) {
            events.log.clear(); pipe?.close(); now = 6_000
            val p = pipeline()
            backend.error = { failure }
            p.submit(rec(0))
            waitFor("interrupted by $failure") { events.of("down").isNotEmpty() }
            assertTrue("$failure: ${events.log}", events.of("down offline").isEmpty())
            assertTrue("$failure: ${events.log}", events.of("online false").isEmpty())
            assertTrue("$failure: never a stop", events.of("fatal").isEmpty())
            assertTrue(events.of("down")[0].startsWith(if (failure is ApiException && failure.status != 500) "down provider" else "down server"))
        }
    }

    @Test fun theServiceIsTriedAgainNoSoonerThanTheServerAskedAndTheSessionRecovers() {
        val p = pipeline()
        var failing = true
        backend.error = { if (failing) ApiException(503, "provider_unavailable", 0, "", 30_000, "provider_error") else null }
        p.submit(rec(0))
        waitFor("down") { events.of("down provider").isNotEmpty() }
        assertEquals("down provider 30000", events.of("down")[0])
        val sent = backend.calls.get()
        now = 29_000; p.submit(rec(1)); Thread.sleep(30)
        assertEquals("not before Retry-After", sent, backend.calls.get())
        failing = false
        now = 30_000; p.submit(rec(2))
        waitFor("recovered") { events.log.contains("online true") }
        p.submit(rec(3))
        waitFor("speaking") { voice.spoken.size == 2 }
        assertEquals(listOf("ខ្មែរ sc", "ខ្មែរ sd"), voice.spoken.toList()) // the current dialogue, nothing stale, nothing twice
        assertEquals(1, p.recoveries)
    }

    @Test fun wifiDropAndReturnSaysNoInternetThenResumesAtOnceWhenTheNetworkComesBack() {
        val p = pipeline()
        netValidated = false; pingOk = false
        backend.error = { if (netValidated == false) IOException("Network is unreachable") else null }
        p.submit(rec(0))
        waitFor("offline") { events.of("down offline").isNotEmpty() }
        for (n in 1..4) { now += 3_000; p.submit(rec(n)) } // back-off grows while offline; the queue stays empty
        waitFor("probing") { backend.calls.get() >= 4 }
        Thread.sleep(60) // the last probe has finished
        // Wi-Fi back (or mobile data takes over): Android tells the service, which tells the pipeline
        netValidated = true; pingOk = true
        now += 1; p.networkChanged()
        p.submit(rec(10))
        waitFor("back") { events.log.contains("online true") }
        p.submit(rec(11))
        waitFor("speaking") { voice.spoken.size == 2 }
        assertEquals(listOf("ខ្មែរ sk", "ខ្មែរ sl"), voice.spoken.toList())
        assertTrue(events.of("fatal").isEmpty())
    }

    @Test fun aCauseThatChangesIsShownAgainNotHidden() {
        val p = pipeline()
        backend.error = { IOException("x") }
        netValidated = true; pingOk = false
        p.submit(rec(0))
        waitFor("unreachable") { events.of("down unreachable").isNotEmpty() }
        netValidated = false // the Wi-Fi went away as well
        now += 60_000; p.submit(rec(1))
        waitFor("offline") { events.of("down offline").isNotEmpty() }
        assertEquals(listOf("unreachable", "offline"), events.of("down").map { it.split(' ')[1] })
    }

    @Test fun repeatedInterruptionsOverFourSimulatedHoursNeverStopTheSessionOrRepeatASentence() {
        val p = pipeline()
        val causes = listOf<() -> Exception>(
            { ApiException(429, "rate_limited", 0, "", 20_000) }, { ApiException(502, "stt_failed", 0, "", 0, "provider_error") },
            { netValidated = false; pingOk = false; IOException("down") }, { ApiException.from(500, "") }, { SocketTimeoutException() },
        )
        var failWith: (() -> Exception)? = null
        backend.error = { failWith?.invoke() }
        var n = 0; var expected = 0; var interruptions = 0
        while (now < 4 * 60 * 60_000L) {
            // dialogue …
            failWith = null; netValidated = true; pingOk = true
            now += 31_000; p.networkChanged()
            p.submit(rec(n++)); expected++
            waitFor("recovered") { p.interruption() == null && backend.calls.get() > 0 }
            repeat(2) { p.submit(rec(n++)); expected++ }
            waitFor("spoken $expected") { voice.spoken.size == expected }
            // … then an interruption of some kind, every ten minutes
            failWith = causes[interruptions++ % causes.size]
            now += 600_000; p.submit(rec(n++))
            waitFor("interrupted") { p.interruption() != null }
        }
        assertTrue(n < 127)
        assertTrue("${events.of("fatal")}", events.of("fatal").isEmpty())
        assertEquals("every sentence of dialogue spoken exactly once, in order", expected, voice.spoken.size)
        assertEquals(voice.spoken.size, voice.spoken.toSet().size)
        assertEquals(interruptions - 1, p.recoveries)
        assertTrue(interruptions >= 20)
    }

    // ---- start policy, long silence, persisted events, voices ------------------------------------------------------

    @Test fun startIsRetriedForHoursAndLongSilenceNeverStops() {
        val idle = IdlePolicy()
        var w = 0L; var total = 0L
        while (total < 4 * 60 * 60_000L) { w = idle.nextStartWait(w); total += w }
        assertEquals(30_000L, w)
        for (min in listOf(30L, 120L, 240L)) assertTrue(idle.lowPower(min * 60_000)) // waits in low power, never ends
    }

    @Test fun interruptionEventsSurviveARestartAndCarryNoSecretOrText() {
        var stored = ""
        val log = OutageLog("", { stored = it }, { 1_000L })
        log.add("down", "service trouble (HTTP 503 provider_unavailable)", 503)
        log.add("down", "token abcdefghijklmnopqrstuvwxyz0123456789 at https://live.chandyhack.com/api/x?t=secret")
        log.add("up", "recovered", durMs = 12_000)
        val again = OutageLog(stored) // the app was closed and opened again
        assertEquals(3, again.all().size)
        assertEquals(503, again.all()[0].status); assertEquals(12_000L, again.all()[2].durMs)
        val text = again.json()
        assertFalse(text.contains("abcdefghijklmnopqrstuvwxyz")); assertFalse(text.contains("secret")); assertFalse(text.contains("chandyhack"))
        repeat(100) { again.add("down", "x$it") }
        assertEquals(OutageLog.MAX, again.all().size)
        assertTrue(OutageLog("not json").all().isEmpty())
    }

    @Test fun aNetworkDropDoesNotCostTheNaturalVoiceForTheRestOfTheSession() {
        var t = 0L; var azureDown = true; val changes = ArrayList<String>()
        fun engine(name: String, fails: () -> Exception?) = object : VoiceEngine {
            override val name = name
            override fun prepare(text: String, rate: Double): Any { fails()?.let { throw it }; return "$name:$text" }
            override fun play(prepared: Any, cancel: CancelToken) {}
        }
        val router = VoiceRouter(listOf(engine("azure") { if (azureDown) IOException("no route") else null }, engine("device") { null }),
            { listOf("azure", "device") }, listOf("azure", "device"), { t }, listener = object : VoiceRouter.Listener {
                override fun onSwitch(from: String, to: String, why: VoiceRouter.SwitchReason) { changes.add("$from>$to ${why.wire}") }
            })
        repeat(10) { assertEquals("device", router.prepare("x$it", 1.0)!!.engine.name) } // ten sentences during the outage
        assertEquals(VoiceRouter.State.RESTING, router.state("azure"))
        azureDown = false; t += VoiceRouter.REST_MS
        assertEquals("azure", router.prepare("y", 1.0)!!.engine.name) // the natural voice is back
        assertEquals(listOf("device>azure back"), changes)
        // the free characters really used up: exhausted until the reset (4.2: no longer retired for good), and the switch is announced
        changes.clear()
        var quota = false
        val q = VoiceRouter(listOf(engine("azure") { if (quota) ApiException(402, "free_exhausted", 1) else null }, engine("device") { null }),
            { listOf("azure", "device") }, listOf("azure", "device"), { t }, listener = object : VoiceRouter.Listener {
                override fun onSwitch(from: String, to: String, why: VoiceRouter.SwitchReason) { changes.add("$from>$to ${why.wire}") }
            })
        assertEquals("azure", q.prepare("a", 1.0)!!.engine.name)
        quota = true
        assertEquals("device", q.prepare("b", 1.0)!!.engine.name)
        assertEquals(listOf("azure>device quota"), changes)
    }

    @Test fun anExpiredSignInStillStopsWithItsOwnReasonNotNoInternet() {
        val p = pipeline()
        backend.error = { ApiException.from(401, """{"error":"unauthorized"}""") }
        p.submit(rec(0))
        waitFor("fatal") { events.of("fatal").isNotEmpty() }
        assertEquals(listOf("fatal unauthorized"), events.of("fatal"))
        assertTrue(events.of("down").isEmpty())
        assertNull(p.interruption())
    }
}
