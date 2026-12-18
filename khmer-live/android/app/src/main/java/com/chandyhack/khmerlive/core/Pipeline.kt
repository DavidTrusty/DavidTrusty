package com.chandyhack.khmerlive.core

import java.io.IOException
import java.util.concurrent.LinkedBlockingQueue

/**
 * Recording → words (api/transcribe.php) → Khmer (api/translate.php) → voice, with the guarantees
 * of CLAUDE.md rule 8: sentences are translated and spoken in the order heard, each exactly once,
 * never overlapping.
 *
 *  - At most two recordings are transcribed at the same time; results are handed on in the order
 *    the recordings were made.
 *  - The previous words go along as context, the language as a hint once it has been the same
 *    twice — every sixth recording goes without, as a re-check.
 *  - One thread translates, in order, with the last six sentence pairs as context.
 *  - [transition] starts a new "epoch": everything of the previous clip that has not started
 *    speaking is abandoned, and context and language hint are forgotten.
 *  - Network trouble never ends the session: recordings made while offline are not queued (they
 *    would be spoken minutes late), one recording per back-off interval probes the connection.
 *  - A refusal that means "stop" (free allowance used up, access code no longer valid, …) is
 *    reported once through [Events.onFatal] and nothing more is sent.
 */
class Pipeline(
    private val backend: Backend,
    voice: Voice,
    private val events: Events,
    private val opts: Options = Options(),
    private val clock: () -> Long = System::currentTimeMillis,
) {
    class Options(
        /** 3.6 Smart Dubbing: chooses the Khmer voice of each sentence from the sound of its recording (null = the engine's own voice) */
        val dubbing: SmartDubbing? = null,
        val userRate: () -> Double = { 1.0 },
        /** dropping the audio of old sentences when far behind is allowed (phone-audio source only) */
        val dropAllowed: () -> Boolean = { true },
        val spellNumbers: () -> Boolean = { true },
        val policy: BacklogPolicy = BacklogPolicy(),
        val maxWaitingRecordings: Int = 3,
        val retryDelayMs: Long = 800,
        val backoffStartMs: Long = 1000,
        val backoffMaxMs: Long = 30_000,
        /** retries after 429 / 5xx / dropped connections; null = the defaults with [retryDelayMs] as the base wait */
        val retry: RetryPolicy? = null,
        /** the voice does not say a sentence again that it said moments ago (the subtitle still shows) */
        val dedupe: Boolean = true,
        /** real timings for Diagnostics (3.4); null = not measured */
        val metrics: LatencyTracker? = null,
        /** tidy the Khmer sentence for the voice (KhmerSpeech.polish) */
        val polish: Boolean = true,
        /** called with the server's name of the recogniser / translator that answered */
        val onProvider: (kind: String, name: String) -> Unit = { _, _ -> },
        /**
         * 3.9: false = subtitles only. Translated lines are shown but not sent to the voice, so no voice request is made
         * (this is the listener's choice, not a dropped sentence: nothing is reported as skipped). Replay still speaks.
         */
        val speak: () -> Boolean = { true },
        /**
         * 4.1.1: why a recognition request failed. The service passes [Reachability.classify] (Android's validated
         * network + the server's ping); the default knows only the exception, and never says OFFLINE without proof.
         */
        val classify: (Throwable) -> NetCause = { NetCause.classify(it) },
    )

    interface Events {
        /** words recognised (shown while the translation is on its way) */
        fun onHeard(id: Int, text: String, lang: String) {}
        fun onTranslated(id: Int, khmer: String) {}
        /** the translation failed: show the original words and a notice — content is never lost silently */
        fun onTranslateFailed(id: Int, source: String) {}
        /**
         * Something heard will not be spoken: "catch_up" (voice far behind: audio dropped, subtitle shown),
         * "transition" (the listener moved to another clip), "slow_network" (a recording waited too long to be sent),
         * "skip" / "catch_up" (asked for by the listener), "pause" (paused or a phone call), "duplicate" (the voice
         * said the same sentence moments ago; its subtitle was shown).
         */
        fun onAudioSkipped(id: Int, reason: String) {}
        fun onNoVoice(id: Int) {}
        /** 3.9: the voice of [id] starts playing now */
        fun onVoiceStart(id: Int) {}
        fun onOnline(online: Boolean) {}
        /**
         * 4.1.1: recognition is interrupted for [cause] (never a stop, never a per-minute limit: that is [onLimited]); the
         * next try is at [untilMs]. Called when an interruption starts and again when its cause changes.
         * The default keeps the 3.6.1 event.
         */
        fun onInterrupted(cause: NetCause, untilMs: Long) { onOnline(false) }
        /** 3.6.1: a free service's per-minute limit or short cooldown: waiting until [untilMs], then it goes on by itself */
        fun onLimited(untilMs: Long) {}
        fun onSpeaking(speaking: Boolean) {}
        fun onRemaining(requests: Int, source: String?) {}
        fun onStretch(stretch: Double) {}
        /** a non-fatal refusal (429 / 5xx): the request is being tried again */
        fun onRetrying() {}
        fun onFatal(e: ApiException) {}
    }

    companion object { const val REPLAY_ID = -1 }

    private class Job(val seq: Int, val epoch: Int, val wav: ByteArray, val analysis: java.util.concurrent.Future<SmartDubbing.Analysis?>? = null)
    private class Heard(val id: Int, val epoch: Int, val text: String, val lang: String, val analysis: java.util.concurrent.Future<SmartDubbing.Analysis?>? = null) { @Volatile var style: VoiceStyle? = null }
    // 3.6: the speaker analysis runs beside recognition (local arithmetic, a few ms), never in its way
    private val analysisPool = java.util.concurrent.Executors.newSingleThreadExecutor { r -> Thread(r, "kl-speaker").apply { isDaemon = true } }
    private var lastStyle: VoiceStyle? = null

    private val lock = Object()
    private var epoch = 0
    private var closed = false
    private var fatal = false

    // recognition
    private val waiting = ArrayDeque<Job>()
    private val done = HashMap<Int, Heard?>()
    private var seq = 0
    private var nextDeliver = 0
    private var tail = ""
    private var lang = ""
    private var langRuns = 0
    private var sinceCheck = 0
    private var offline = false
    private var backoffMs = opts.backoffStartMs
    private var nextAttemptAt = 0L
    private var probing = false
    private var probeSeq = -1
    private var downCause: NetCause? = null
    /** 4.1.1, Diagnostics: recordings sent to test the connection during interruptions, and interruptions that ended */
    @Volatile var probes = 0; private set
    @Volatile var recoveries = 0; private set

    // translation
    private val heard = LinkedBlockingQueue<Heard>()
    private val context = ArrayList<Pair<String, String>>()
    private var translateCancel: CancelToken? = null
    private var lastKhmer = ""
    private var lastSpeakable = ""

    private val retry = opts.retry ?: RetryPolicy(baseDelayMs = opts.retryDelayMs)
    private val dedupe = SpeechDedupe(clock = clock)

    private val speech = SpeechQueue(voice, opts.policy, opts.userRate, opts.dropAllowed,
        onSkip = { id, why -> events.onAudioSkipped(id, why) }, onSpeaking = { events.onSpeaking(it) }, onNoVoice = { events.onNoVoice(it) },
        clock = clock, metrics = opts.metrics, onStart = { events.onVoiceStart(it) })

    private val threads = listOf(
        Thread({ sttLoop() }, "kl-stt-1"), Thread({ sttLoop() }, "kl-stt-2"), Thread({ translateLoop() }, "kl-translate"),
    ).onEach { it.isDaemon = true; it.start() }

    /** The language the recogniser currently reports ("" until known). */
    fun language(): String = synchronized(lock) { lang }
    fun speechLagMs(): Long = speech.lagMs()

    /** A finished recording (raw 16 kHz PCM16) from the chunker. */
    fun submit(pcm: ByteArray, turn: Boolean = false) {
        val dropped = ArrayList<Int>()
        synchronized(lock) {
            if (closed || fatal) return
            if (offline) {
                // not queued while offline; one recording per back-off interval tests the connection
                if (probing || clock() < nextAttemptAt) return
                probing = true; probeSeq = seq; probes++
            }
            opts.metrics?.cut(seq, pcm.size * 1000L / Pcm.BYTES_PER_SEC)
            val analysis = opts.dubbing?.takeIf { it.auto() }?.let { d -> try { analysisPool.submit<SmartDubbing.Analysis?> { d.analyze(pcm, turn) } } catch (_: Exception) { null } }
            waiting.addLast(Job(seq++, epoch, Pcm.wav(pcm), analysis))
            // a slow connection must not build a queue of old audio: the stalest waiting recording goes
            while (waiting.size > opts.maxWaitingRecordings) { val old = waiting.removeFirst(); done[old.seq] = null; dropped.add(old.seq) }
            deliverLocked()
            lock.notifyAll()
        }
        dropped.forEach { events.onAudioSkipped(it, "slow_network") } // never silently
    }

    /** The listener moved to another clip. */
    fun transition() = abandon("transition")

    /** Pause (or a phone call): like a transition, and the sentence being spoken stops too. The dropped sentences are reported as "pause". */
    fun silence() { abandon("pause"); speech.stopNow() }

    /**
     * "Catch up" (the voice is far behind): the audio of every sentence waiting to be spoken is dropped
     * and the sentence being spoken stops. Recognition and translation go on, so no subtitle is lost;
     * the dropped sentences are reported as "catch_up" (never silently).
     */
    fun catchUp() = synchronized(speakLock) {
        speech.clearWaiting("catch_up")
        speech.stopNow()
    }

    /** Hold / release the voice while another app has audio focus for a moment (FocusPolicy). */
    fun holdVoice(on: Boolean) = speech.hold(on)

    private fun abandon(reason: String) {
        synchronized(lock) {
            epoch++
            for (j in waiting) done[j.seq] = null
            waiting.clear()
            probing = false
            tail = ""; lang = ""; langRuns = 0; sinceCheck = 0
            context.clear()
            heard.clear()
            translateCancel?.cancel()
            deliverLocked()
        }
        dedupe.clear()
        speech.clearWaiting(reason)
    }

    /**
     * Manual "skip" (floating controller / notification / web app): everything of the current clip
     * that is queued, being recognised or being translated is abandoned and the sentence being spoken
     * stops — the same as a clip change, plus stopping the voice at once. The skipped sentences are
     * reported through [Events.onAudioSkipped] with reason "skip" (never silently).
     */
    fun skip() = synchronized(speakLock) {
        synchronized(lock) {
            epoch++
            for (j in waiting) done[j.seq] = null
            waiting.clear()
            probing = false
            tail = ""; lang = ""; langRuns = 0; sinceCheck = 0
            context.clear()
            heard.clear()
            translateCancel?.cancel()
            deliverLocked()
        }
        dedupe.clear()
        speech.clearWaiting("skip")
        speech.stopNow()
    }

    /**
     * Held from "is this sentence still current?" to "handed to the voice", and by [skip] around its whole
     * clean-up, so a sentence translated just before a skip can never be spoken after it.
     * Order: speakLock, then lock / the speech queue's lock.
     */
    private val speakLock = Object()

    /** The last Khmer sentence that was handed to the voice ("" before the first one). */
    fun lastKhmer(): String = synchronized(lock) { lastKhmer }

    /**
     * "Say it again": the last Khmer sentence is spoken once more, next in line (after the sentence
     * being spoken). Returns false when there is nothing to repeat. A deliberate repetition asked for
     * by the listener — it does not count as a duplicate in the sense of rule 8.
     */
    fun replay(): Boolean {
        val style: VoiceStyle?
        val text = synchronized(lock) { if (closed || fatal || lastSpeakable.isEmpty()) return false; style = lastStyle; lastSpeakable }
        speech.enqueueNext(REPLAY_ID, text, style)
        return true
    }

    /**
     * 3.9: say one earlier Khmer line of this session again (the listener chose it in the transcript). Spoken next,
     * with the session voice (no speaker style: the line's recording is not kept). One voice request, asked for by the user.
     */
    fun replayText(khmer: String): Boolean {
        if (khmer.isBlank()) return false
        synchronized(lock) { if (closed || fatal) return false }
        val t = (if (opts.spellNumbers()) KhmerNumbers.speakable(khmer) else khmer).let { if (opts.polish) KhmerSpeech.polish(it).ifEmpty { it } else it }
        speech.enqueueNext(REPLAY_ID, t, null)
        return true
    }

    fun close() {
        synchronized(lock) { closed = true; waiting.clear(); heard.clear(); translateCancel?.cancel(); lock.notifyAll() }
        threads.forEach { it.interrupt() }
        analysisPool.shutdownNow()
        speech.close()
    }

    // ---- recognition ------------------------------------------------------------------------------

    private fun sttLoop() {
        try {
            while (true) {
                val job: Job
                val hint: String?
                val prompt: String?
                synchronized(lock) {
                    while (!closed && waiting.isEmpty()) lock.wait()
                    if (closed) return
                    job = waiting.removeFirst()
                    // hint the language when it has been stable; every 6th recording goes without, as a re-check
                    val useHint = lang.isNotEmpty() && langRuns >= 2 && sinceCheck < 5
                    sinceCheck = if (useHint) sinceCheck + 1 else 0
                    hint = if (useHint) lang else null
                    prompt = tail.ifEmpty { null }
                }
                var result: Heard? = null
                try {
                    val t = transcribeWithRetry(job, hint, prompt)
                    if (t != null) result = onTranscript(job, t)
                } catch (e: ApiException) {
                    if (e.fatal) fail(e) else interrupted(opts.classify(e), NetCause.askedWaitMs(e)) // resetAt is wall-clock time
                } catch (e: IOException) {
                    interrupted(opts.classify(e), 0L)
                } finally {
                    synchronized(lock) {
                        // a probe that was abandoned (clip changed) must not block the next probe
                        if (probing && probeSeq == job.seq) probing = false
                        done[job.seq] = result; deliverLocked()
                    }
                }
            }
        } catch (_: InterruptedException) { /* closed */ }
    }

    /** A recording is sent at most twice (RetryPolicy): one more try after a dropped connection, if it still matters. */
    private fun transcribeWithRetry(job: Job, hint: String?, prompt: String?): Transcript? {
        if (stale(job.epoch)) return null
        var sent = 0
        while (true) {
            try {
                sent++
                val t0 = clock()
                val t = backend.transcribe(job.wav, hint, prompt)
                opts.metrics?.stt(job.seq, clock() - t0, t.providerMs)
                t.provider?.let { opts.onProvider("stt", it) }
                return t
            } catch (e: Exception) {
                if (e !is IOException && e !is ApiException) throw e
                val wait = retry.transcribeDelay(e, sent) ?: throw e
                Thread.sleep(wait)
                if (stale(job.epoch)) return null
            }
        }
    }

    /** The translation of one sentence, with the retries RetryPolicy allows; null when it was abandoned. */
    private fun translateWithRetry(h: Heard, ctx: List<Pair<String, String>>, cancel: CancelToken): String? {
        var retryNo = 0
        while (true) {
            try {
                val t0 = clock()
                val km = backend.translate(h.text, h.lang, ctx, cancel)
                val tm = backend.lastTranslateTiming()
                opts.metrics?.translated(h.id, clock() - t0, tm?.firstByteMs, tm?.providerMs)
                tm?.provider?.let { opts.onProvider("translate", it) }
                return km
            } catch (e: Exception) {
                if (e !is IOException && e !is ApiException) throw e
                if (cancel.cancelled || stale(h.epoch)) return null
                val wait = retry.translateDelay(e, ++retryNo) ?: throw e
                if (e is ApiException) events.onRetrying()
                Thread.sleep(wait)
                if (cancel.cancelled || stale(h.epoch)) return null
            }
        }
    }

    private fun stale(e: Int): Boolean = synchronized(lock) { closed || fatal || e != epoch }

    private fun onTranscript(job: Job, t: Transcript): Heard? {
        var stretch: Double? = null
        var wasOffline = false
        val out: Heard?
        synchronized(lock) {
            if (offline) { offline = false; wasOffline = true; downCause = null; recoveries++ }
            probing = false; backoffMs = opts.backoffStartMs
            if (job.epoch != epoch) return null
            val l = Langs.norm(t.language).let { if (it == "und") lang else it }
            if (t.text.isNotEmpty()) {
                if (l == lang) langRuns++ else { lang = l; langRuns = 1 }
                tail = (tail + " " + t.text).takeLast(200)
            }
            t.remainingRequests?.let { stretch = if (it > 900) 1.0 else if (it > 400) 1.4 else if (it > 150) 2.0 else 3.0 }
            out = if (t.text.isNotEmpty()) Heard(job.seq, job.epoch, t.text, l.ifEmpty { "und" }, job.analysis) else null
        }
        if (wasOffline) events.onOnline(true)
        t.remainingRequests?.let { events.onRemaining(it, t.remainingSource) }
        stretch?.let { events.onStretch(it) }
        return out
    }

    /**
     * 4.1.1 (was wentOffline): recognition failed for [cause], which is not a stop. The session goes on: recordings
     * made meanwhile are not queued (they would be spoken minutes late); one recording per back-off interval tests
     * the service again, never sooner than the server asked ([askedMs]: Retry-After / resetAt). A per-minute limit
     * waits exactly what was asked; everything else doubles its back-off (1 s → 30 s). Only the user, a used-up
     * DAILY allowance, a revoked sign-in or Android end the session — never a network or provider failure.
     */
    private fun interrupted(cause: NetCause, askedMs: Long) {
        val notify: Boolean; val until: Long
        synchronized(lock) {
            if (closed || fatal) return
            val first = !offline
            if (!first && !probing && cause == downCause) return // another request already reported it
            notify = first || cause != downCause
            offline = true; probing = false; downCause = cause
            val limited = cause == NetCause.RATE_LIMIT
            nextAttemptAt = clock() + if (limited) maxOf(askedMs, 1_000L) else maxOf(backoffMs, askedMs)
            until = nextAttemptAt
            if (!limited) backoffMs = minOf(opts.backoffMaxMs, backoffMs * 2)
            for (j in waiting) done[j.seq] = null
            waiting.clear()
        }
        if (notify) { if (cause == NetCause.RATE_LIMIT) events.onLimited(until) else events.onInterrupted(cause, until) }
    }

    /**
     * 4.1.1: the phone's network changed (Wi-Fi ↔ mobile, back from none). During an interruption the next
     * recording tests the connection at once instead of waiting out the back-off. Nothing is re-sent.
     */
    fun networkChanged() = synchronized(lock) {
        if (!offline || downCause == NetCause.RATE_LIMIT) return@synchronized
        nextAttemptAt = 0L; backoffMs = opts.backoffStartMs
    }

    /** The cause of the current interruption, null while recognition works. */
    fun interruption(): NetCause? = synchronized(lock) { if (offline) downCause else null }

    private fun fail(e: ApiException) {
        synchronized(lock) {
            if (fatal || closed) return
            fatal = true
            for (j in waiting) done[j.seq] = null
            waiting.clear(); heard.clear()
        }
        events.onFatal(e)
    }

    /** Hands finished recordings to the translator strictly in the order they were made. */
    private fun deliverLocked() {
        while (done.containsKey(nextDeliver)) {
            val h = done.remove(nextDeliver++)
            if (h != null && h.epoch == epoch && !closed && !fatal) {
                // in the order heard: the voice of this sentence (fixed, or matched to the sound of its recording)
                if (h.lang != "km") h.style = opts.dubbing?.decide(try { h.analysis?.get(2, java.util.concurrent.TimeUnit.SECONDS) } catch (_: Exception) { null })
                heard.put(h)
            }
        }
    }

    // ---- translation ------------------------------------------------------------------------------

    private fun translateLoop() {
        try {
            while (true) {
                val h = heard.take()
                val ctx: List<Pair<String, String>>
                val cancel = CancelToken()
                synchronized(lock) {
                    if (closed) return
                    if (fatal || h.epoch != epoch) continue
                    ctx = context.toList()
                    translateCancel = cancel
                }
                // Khmer heard as the source is not translated: it is either Khmer media or our own voice
                if (h.lang == "km") continue
                events.onHeard(h.id, h.text, h.lang)
                opts.metrics?.translateStart(h.id)
                var khmer: String? = null
                try {
                    khmer = translateWithRetry(h, ctx, cancel)
                } catch (e: ApiException) {
                    if (e.fatal) { events.onTranslateFailed(h.id, h.text); fail(e); continue }
                } catch (e: IOException) { /* reported below */ }
                val km: String? = khmer?.takeIf { it.isNotEmpty() }
                val speakable = km?.takeIf { it.isNotEmpty() }?.let { if (opts.spellNumbers()) KhmerNumbers.speakable(it) else it }
                    ?.let { if (opts.polish) KhmerSpeech.polish(it).ifEmpty { it } else it }
                synchronized(speakLock) {
                    val current = synchronized(lock) {
                        val ok = !closed && !fatal && h.epoch == epoch
                        if (ok && km != null && speakable != null) {
                            context.add(h.text to km); while (context.size > 6) context.removeAt(0)
                            lastKhmer = km; lastSpeakable = speakable; lastStyle = h.style
                        }
                        ok
                    }
                    if (!current) return@synchronized // the clip changed (or skip) while this was being translated
                    if (km == null || speakable == null) { events.onTranslateFailed(h.id, h.text); return@synchronized }
                    events.onTranslated(h.id, km)
                    if (!opts.speak()) return@synchronized // 3.9 subtitles only: no voice request
                    // a sentence the voice said moments ago (recogniser repeating itself): subtitle shown, audio not repeated
                    if (opts.dedupe && dedupe.isRepeat(h.text, km)) { events.onAudioSkipped(h.id, "duplicate"); return@synchronized }
                    speech.enqueue(h.id, speakable, h.style)
                }
            }
        } catch (_: InterruptedException) { /* closed */ }
    }
}
