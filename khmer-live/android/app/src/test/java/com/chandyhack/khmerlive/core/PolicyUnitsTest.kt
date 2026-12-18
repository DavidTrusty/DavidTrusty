package com.chandyhack.khmerlive.core

import org.junit.Assert.*
import org.junit.Test
import java.io.IOException

/** The small 3.3 policies: lag badge, drop notices, headphones, audio focus, errors, retries, idle stop, voice preview. */
class PolicyUnitsTest {
    private var now = 1_000_000L

    // ---- LagStatus ----------------------------------------------------------------------------------

    @Test fun lagLevelsAndBadge() {
        assertEquals(LagStatus.Level.OK, LagStatus.of(0))
        assertEquals(LagStatus.Level.OK, LagStatus.of(4_000))
        assertEquals(LagStatus.Level.BEHIND, LagStatus.of(4_001))
        assertEquals(LagStatus.Level.BEHIND, LagStatus.of(10_000))
        assertEquals(LagStatus.Level.FAR_BEHIND, LagStatus.of(10_001))
        assertEquals(0, LagStatus.badgeSeconds(3_900)) // nothing shown while on time
        assertEquals(6, LagStatus.badgeSeconds(5_600))
        assertEquals(12, LagStatus.badgeSeconds(12_400))
        assertEquals(6_000L, LagStatus.published(6_200))
        assertEquals(0L, LagStatus.published(2_000))
        assertFalse(LagStatus.offerCatchUp(9_000))
        assertTrue(LagStatus.offerCatchUp(11_000))
    }

    // ---- DropReport ---------------------------------------------------------------------------------

    @Test fun dropsAreAggregatedIntoOneNoticePerWindow() {
        val r = DropReport(1500) { now }
        assertNull(r.poll())
        assertTrue(r.add("catch_up")); assertTrue(r.add("catch_up")); assertTrue(r.add("slow_network"))
        assertEquals(DropReport.Notice(3, newVideo = false, manual = false), r.poll())
        assertTrue(r.add("catch_up"))
        assertNull(r.poll()) // within 1.5 s of the last notice
        assertTrue(r.pending()); assertEquals(now + 1500, r.nextAt())
        now += 600; assertTrue(r.add("skip"))
        now += 900
        assertEquals(DropReport.Notice(2, newVideo = false, manual = false), r.poll()) // the two drops reported together
        assertFalse(r.pending())
    }

    @Test fun pauseAndDuplicateAreNotAnnouncedButEveryRealDropIs() {
        val r = DropReport(1500) { now }
        assertFalse(r.add("pause")); assertFalse(r.add("duplicate"))
        assertNull(r.poll())
        for (reason in listOf("catch_up", "transition", "skip", "slow_network")) assertTrue(reason, r.add(reason))
    }

    @Test fun newVideoAndManualSkipAlwaysGiveANotice() {
        val r = DropReport(1500) { now }
        r.newVideo(); r.add("transition"); r.add("transition")
        assertEquals(DropReport.Notice(2, newVideo = true, manual = false), r.poll())
        now += 2000
        r.manualSkip()
        assertEquals(DropReport.Notice(0, newVideo = false, manual = true), r.poll()) // nothing was waiting: still said
    }

    // ---- OutputPolicy -------------------------------------------------------------------------------

    private val BT = 8; private val WIRED = 4; private val SPEAKER = 2; private val EARPIECE = 1
    private fun outputPolicy() = OutputPolicy(setOf(BT, WIRED), 120_000) { now }

    @Test fun headphonesUnpluggedPausesAndReconnectResumesOnlyAnAutomaticPause() {
        val o = outputPolicy()
        o.start(listOf(SPEAKER, BT))
        assertEquals(OutputPolicy.Action.PAUSE, o.onDevices(listOf(SPEAKER), translating = true, paused = false, pauseOnUnplug = true, resumeOnReconnect = true))
        assertTrue(o.autoPaused())
        now += 30_000
        assertEquals(OutputPolicy.Action.RESUME, o.onDevices(listOf(SPEAKER, BT), translating = false, paused = true, pauseOnUnplug = true, resumeOnReconnect = true))
        assertFalse(o.autoPaused())
    }

    @Test fun noAutoResumeAfterTwoMinutesOrWhenTheListenerTookOverOrTheSettingIsOff() {
        val o = outputPolicy()
        o.start(listOf(SPEAKER, WIRED))
        o.onDevices(listOf(SPEAKER), true, false, true, true)
        now += 120_001
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER, WIRED), false, true, true, true))

        o.onDevices(listOf(SPEAKER), true, false, true, true)
        o.onUserAction() // the listener pressed pause/resume himself
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER, WIRED), false, true, true, true))

        o.onDevices(listOf(SPEAKER), true, false, true, true)
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER, WIRED), false, true, true, resumeOnReconnect = false))

        // resumed by hand meanwhile: not paused any more, nothing to do
        o.onDevices(listOf(SPEAKER), true, false, true, true)
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER, WIRED), true, paused = false, pauseOnUnplug = true, resumeOnReconnect = true))
    }

    @Test fun nothingHappensWhenOffPausedOrNotHeadphones() {
        val o = outputPolicy()
        o.start(listOf(SPEAKER, BT))
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER), true, false, pauseOnUnplug = false, resumeOnReconnect = true))
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER, BT), true, false, true, true)) // never auto-paused → no resume
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER), translating = false, paused = true, pauseOnUnplug = true, resumeOnReconnect = true))
        o.start(listOf(SPEAKER))
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER, EARPIECE), true, false, true, true))
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER), true, false, true, true))
    }

    @Test fun becomingNoisyPausesOnceEvenWhenTheDeviceCallbackFollows() {
        val o = outputPolicy()
        o.start(listOf(SPEAKER, BT))
        assertEquals(OutputPolicy.Action.PAUSE, o.onNoisy(translating = true, pauseOnUnplug = true))
        assertEquals(OutputPolicy.Action.NONE, o.onDevices(listOf(SPEAKER), false, true, true, true))
        assertEquals(OutputPolicy.Action.NONE, o.onNoisy(false, true))
        assertEquals(OutputPolicy.Action.RESUME, o.onDevices(listOf(SPEAKER, BT), false, true, true, true))
    }

    // ---- FocusPolicy --------------------------------------------------------------------------------

    @Test fun transientLossHoldsTheVoiceUntilFocusComesBack() {
        val f = FocusPolicy { false }
        assertEquals(listOf(FocusPolicy.Action.HOLD_VOICE), f.on(FocusPolicy.Change.LOSS_TRANSIENT))
        assertTrue(f.voiceHeld())
        assertEquals(emptyList<FocusPolicy.Action>(), f.on(FocusPolicy.Change.LOSS_TRANSIENT))
        assertEquals(listOf(FocusPolicy.Action.RELEASE_VOICE), f.on(FocusPolicy.Change.GAIN))
        assertEquals(emptyList<FocusPolicy.Action>(), f.on(FocusPolicy.Change.GAIN))
        assertEquals(emptyList<FocusPolicy.Action>(), f.on(FocusPolicy.Change.LOSS_TRANSIENT_CAN_DUCK))
    }

    @Test fun permanentLossPausesTheMicrophoneSessionOnly() {
        assertEquals(listOf(FocusPolicy.Action.PAUSE_SESSION), FocusPolicy { true }.on(FocusPolicy.Change.LOSS))
        // phone-audio source: the app taking focus is the video being translated — never pause for it
        assertEquals(emptyList<FocusPolicy.Action>(), FocusPolicy { false }.on(FocusPolicy.Change.LOSS))
        val f = FocusPolicy { true }
        f.on(FocusPolicy.Change.LOSS_TRANSIENT)
        assertEquals(listOf(FocusPolicy.Action.RELEASE_VOICE, FocusPolicy.Action.PAUSE_SESSION), f.on(FocusPolicy.Change.LOSS))
    }

    @Test fun abandoningFocusEndsAHoldBecauseNoGainWouldCome() {
        val f = FocusPolicy { false }
        assertEquals(emptyList<FocusPolicy.Action>(), f.onAbandoned())
        f.on(FocusPolicy.Change.LOSS_TRANSIENT)
        assertEquals(listOf(FocusPolicy.Action.RELEASE_VOICE), f.onAbandoned())
        assertFalse(f.voiceHeld())
    }

    // ---- ErrorMessages / RetryPolicy / RetryAfter --------------------------------------------------

    @Test fun everyKnownCodeHasItsMessageAndUnknownCodesAreNeutral() {
        assertEquals(ErrorMessages.Key.UNAUTHORIZED, ErrorMessages.key(ApiException(401, "whatever")))
        assertEquals(ErrorMessages.Key.UNAUTHORIZED, ErrorMessages.key(ApiException(403, "unauthorized")))
        assertEquals(ErrorMessages.Key.FREE_EXHAUSTED, ErrorMessages.key(ApiException(402, "free_exhausted", 1_800_000_000)))
        assertEquals(ErrorMessages.Key.LIMIT_REACHED, ErrorMessages.key(ApiException(429, "limit_reached")))
        assertEquals(ErrorMessages.Key.NOT_APPROVED, ErrorMessages.key(ApiException(403, "not_approved")))
        assertEquals(ErrorMessages.Key.HTTPS, ErrorMessages.key(ApiException(0, "https_required")))
        assertEquals(ErrorMessages.Key.UNAVAILABLE, ErrorMessages.key(ApiException(503, "provider_unavailable")))
        // unknown: never "free allowance used up"
        assertEquals(ErrorMessages.Key.SERVICE_STOPPED, ErrorMessages.key(ApiException(500, "http_500")))
        assertEquals(ErrorMessages.Key.SERVICE_STOPPED, ErrorMessages.key(ApiException(402, "something_new")))
        assertEquals(ErrorMessages.Key.SERVICE_RETRYING, ErrorMessages.key(ApiException(502, "bad_gateway"), stopping = false))
        assertTrue(ErrorMessages.showsReset(ErrorMessages.Key.FREE_EXHAUSTED)); assertTrue(ErrorMessages.showsReset(ErrorMessages.Key.LIMIT_REACHED))
        assertFalse(ErrorMessages.showsReset(ErrorMessages.Key.SERVICE_STOPPED))
    }

    @Test fun onlyRateLimitsAndServerTroubleAreRetried() {
        assertTrue(ErrorMessages.retryable(ApiException(429, "http_429")))
        assertTrue(ErrorMessages.retryable(ApiException(503, "http_503")))
        assertFalse(ErrorMessages.retryable(ApiException(429, "limit_reached"))) // a stop code is final
        assertFalse(ErrorMessages.retryable(ApiException(503, "provider_unavailable")))
        assertFalse(ErrorMessages.retryable(ApiException(400, "bad_request")))
        assertFalse(ErrorMessages.retryable(ApiException(402, "free_exhausted")))
    }

    @Test fun translateRetriesTwiceHonouringRetryAfterUpToTenSeconds() {
        val r = RetryPolicy(baseDelayMs = 800)
        assertEquals(3_000L, r.translateDelay(ApiException(429, "http_429", retryAfterMs = 3_000), 1))
        assertEquals(10_000L, r.translateDelay(ApiException(503, "http_503", retryAfterMs = 60_000), 2)) // capped
        assertNull(r.translateDelay(ApiException(503, "http_503", retryAfterMs = 1_000), 3)) // at most two retries
        assertEquals(1_600L, r.translateDelay(ApiException(500, "http_500"), 2)) // no Retry-After: growing base wait
        assertNull(r.translateDelay(ApiException(402, "free_exhausted"), 1))
        assertEquals(800L, r.translateDelay(IOException("reset"), 1))
        assertNull(r.translateDelay(IOException("reset"), 2))
    }

    @Test fun aRecordingIsNeverSentMoreThanTwice() {
        val r = RetryPolicy(baseDelayMs = 800)
        // a server refusal is not repeated at once (the pipeline backs off as for an outage)
        assertNull(r.transcribeDelay(ApiException(429, "http_429", retryAfterMs = 2_000), sentSoFar = 1))
        assertNull(r.transcribeDelay(ApiException(503, "http_503"), sentSoFar = 1))
        assertEquals(800L, r.transcribeDelay(IOException("x"), 1))
        assertNull(r.transcribeDelay(IOException("x"), 2))
        assertNull(r.transcribeDelay(ApiException(401, "unauthorized"), 1))
    }

    @Test fun retryAfterSecondsAndDates() {
        assertEquals(5_000L, RetryAfter.parseMs("5"))
        assertEquals(0L, RetryAfter.parseMs(null)); assertEquals(0L, RetryAfter.parseMs("")); assertEquals(0L, RetryAfter.parseMs("soon"))
        assertEquals(0L, RetryAfter.parseMs("-3"))
        val base = java.time.ZonedDateTime.parse("Wed, 21 Oct 2026 07:28:00 GMT", java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli()
        assertEquals(7_000L, RetryAfter.parseMs("Wed, 21 Oct 2026 07:28:07 GMT", base))
        assertEquals(0L, RetryAfter.parseMs("Wed, 21 Oct 2026 07:27:00 GMT", base)) // in the past
    }

    // ---- IdlePolicy ---------------------------------------------------------------------------------

    @Test fun startBackoffDoublesToThirtySecondsAndNeverGivesUp() {
        // 4.1.1: the owner asked for Live Media to run until he stops it. The 5-minute "no internet, stopped" at Start is gone.
        val p = IdlePolicy()
        var wait = 0L
        val waits = ArrayList<Long>()
        repeat(500) { wait = p.nextStartWait(wait); waits.add(wait) } // > 4 hours of waiting: still a next try
        assertEquals(listOf(1_000L, 2_000L, 4_000L, 8_000L, 16_000L, 30_000L, 30_000L), waits.take(7))
        assertTrue(waits.all { it in 1_000L..30_000L })
    }

    @Test fun longSilenceOnlyLowersPowerItNeverStops() {
        val p = IdlePolicy()
        assertFalse(p.lowPower(14 * 60_000L))
        assertTrue(p.lowPower(15 * 60_000L))
        assertTrue(p.lowPower(4 * 60 * 60_000L)) // four hours of a paused film: waiting in low power, not ended
        // SilenceWatch counts continuous silence and forgets it at the first sound (→ the wake lock is taken again)
        val w = SilenceWatch()
        repeat(9_000) { w.feed(0.0, false) }
        assertTrue(p.lowPower(w.silentMs()))
        w.feed(0.1, false)
        assertEquals(0L, w.silentMs())
        assertFalse(p.lowPower(w.silentMs()))
    }

    // ---- VoicePreview -------------------------------------------------------------------------------

    @Test fun voicePreviewFollowsTheServer() {
        val info = SessionInfo(false, "free", "free", "groq", "gemini", listOf("device", "azure", "piper", "azure"), "eastus", "km-KH-SreymomNeural", "km-KH-PisethNeural", true)
        assertEquals("km-KH-PisethNeural", VoicePreview.voiceName(info, "male"))
        assertEquals("km-KH-SreymomNeural", VoicePreview.voiceName(info, "female"))
        assertEquals(listOf("device", "azure"), VoicePreview.engines(info)) // the server's order, unknown engines dropped
        assertTrue(VoicePreview.allowed(info))
        assertFalse(VoicePreview.allowed(info.copy(simulated = true)))
    }
}
