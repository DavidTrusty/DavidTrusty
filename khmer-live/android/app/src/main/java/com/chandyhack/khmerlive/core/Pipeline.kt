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
        val userRate: () -> Double = { 1.0 },
        /** dropping the audio of old sentences when far behind is allowed (phone-audio source only) */
        val dropAllowed: () -> Boolean = { true },
        val spellNumbers: () -> Boolean = { true },
        val policy: BacklogPolicy = BacklogPolicy(),
        val maxWaitingRecordings: Int = 3,
        val retryDelayMs: Long = 800,
        val backoffStartMs: Long = 1000,
        val backoffMaxMs: Long = 30_000,
    )

    interface Events {
        /** words recognised (shown while the translation is on its way) */
        fun onHeard(id: Int, text: String, lang: String) {}
        fun onTranslated(id: Int, khmer: String) {}
        /** the translation failed: show the original words and a notice — content is never lost silently */
        fun onTranslateFailed(id: Int, source: String) {}
        /**
         * Something heard will not be spoken: "catch_up" (voice far behind: audio dropped, subtitle shown),
         * "transition" (the listener moved to another clip), "slow_network" (a recording waited too long to be sent).
         */
        fun onAudioSkipped(id: Int, reason: String) {}
        fun onNoVoice(id: Int) {}
        fun onOnline(online: Boolean) {}
        fun onSpeaking(speaking: Boolean) {}
        fun onRemaining(requests: Int, source: String?) {}
        fun onStretch(stretch: Double) {}
        fun onFatal(e: ApiException) {}
    }

    companion object { const val REPLAY_ID = -1 }

    private class Job(val seq: Int, val epoch: Int, val wav: ByteArray)
    private class Heard(val id: Int, val epoch: Int, val text: String, val lang: String)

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

    // translation
    private val heard = LinkedBlockingQueue<Heard>()
    private val context = ArrayList<Pair<String, String>>()
    private var translateCancel: CancelToken? = null
    private var lastKhmer = ""
    private var lastSpeakable = ""

    private val speech = SpeechQueue(voice, opts.policy, opts.userRate, opts.dropAllowed,
        onSkip = { id, why -> events.onAudioSkipped(id, why) }, onSpeaking = { events.onSpeaking(it) }, onNoVoice = { events.onNoVoice(it) })

    private val threads = listOf(
        Thread({ sttLoop() }, "kl-stt-1"), Thread({ sttLoop() }, "kl-stt-2"), Thread({ translateLoop() }, "kl-translate"),
    ).onEach { it.isDaemon = true; it.start() }

    /** The language the recogniser currently reports ("" until known). */
    fun language(): String = synchronized(lock) { lang }
    fun speechLagMs(): Long = speech.lagMs()

    /** A finished recording (raw 16 kHz PCM16) from the chunker. */
    fun submit(pcm: ByteArray) {
        val dropped = ArrayList<Int>()
        synchronized(lock) {
            if (closed || fatal) return
            if (offline) {
                // not queued while offline; one recording per back-off interval tests the connection
                if (probing || clock() < nextAttemptAt) return
                probing = true; probeSeq = seq
            }
            waiting.addLast(Job(seq++, epoch, Pcm.wav(pcm)))
            // a slow connection must not build a queue of old audio: the stalest waiting recording goes
            while (waiting.size > opts.maxWaitingRecordings) { val old = waiting.removeFirst(); done[old.seq] = null; dropped.add(old.seq) }
            deliverLocked()
            lock.notifyAll()
        }
        dropped.forEach { events.onAudioSkipped(it, "slow_network") } // never silently
    }

    /** The listener moved to another clip. */
    fun transition() {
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
        speech.clearWaiting("transition")
    }

    /** Pause: like a transition, and the sentence being spoken stops too. */
    fun silence() { transition(); speech.stopNow() }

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
        val text = synchronized(lock) { if (closed || fatal || lastSpeakable.isEmpty()) return false; lastSpeakable }
        speech.enqueueNext(REPLAY_ID, text)
        return true
    }

    fun close() {
        synchronized(lock) { closed = true; waiting.clear(); heard.clear(); translateCancel?.cancel(); lock.notifyAll() }
        threads.forEach { it.interrupt() }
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
                    if (e.fatal) fail(e) else wentOffline()
                } catch (e: IOException) {
                    wentOffline()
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

    private fun transcribeWithRetry(job: Job, hint: String?, prompt: String?): Transcript? {
        if (stale(job.epoch)) return null
        return try { backend.transcribe(job.wav, hint, prompt) } catch (e: IOException) {
            // one more try for a dropped connection, if this recording still matters
            Thread.sleep(opts.retryDelayMs)
            if (stale(job.epoch)) return null
            backend.transcribe(job.wav, hint, prompt)
        }
    }

    private fun stale(e: Int): Boolean = synchronized(lock) { closed || fatal || e != epoch }

    private fun onTranscript(job: Job, t: Transcript): Heard? {
        var stretch: Double? = null
        var wasOffline = false
        val out: Heard?
        synchronized(lock) {
            if (offline) { offline = false; wasOffline = true }
            probing = false; backoffMs = opts.backoffStartMs
            if (job.epoch != epoch) return null
            val l = Langs.norm(t.language).let { if (it == "und") lang else it }
            if (t.text.isNotEmpty()) {
                if (l == lang) langRuns++ else { lang = l; langRuns = 1 }
                tail = (tail + " " + t.text).takeLast(200)
            }
            t.remainingRequests?.let { stretch = if (it > 900) 1.0 else if (it > 400) 1.4 else if (it > 150) 2.0 else 3.0 }
            out = if (t.text.isNotEmpty()) Heard(job.seq, job.epoch, t.text, l.ifEmpty { "und" }) else null
        }
        if (wasOffline) events.onOnline(true)
        t.remainingRequests?.let { events.onRemaining(it, t.remainingSource) }
        stretch?.let { events.onStretch(it) }
        return out
    }

    private fun wentOffline() {
        val first: Boolean
        synchronized(lock) {
            if (closed || fatal) return
            first = !offline
            if (!first && !probing) return // another request already reported it
            offline = true; probing = false
            nextAttemptAt = clock() + backoffMs
            backoffMs = minOf(opts.backoffMaxMs, backoffMs * 2)
            for (j in waiting) done[j.seq] = null
            waiting.clear()
        }
        if (first) events.onOnline(false)
    }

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
            if (h != null && h.epoch == epoch && !closed && !fatal) heard.put(h)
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
                var khmer: String? = null
                try {
                    khmer = try { backend.translate(h.text, h.lang, ctx, cancel) } catch (e: IOException) {
                        if (cancel.cancelled || stale(h.epoch)) null
                        else { Thread.sleep(opts.retryDelayMs); if (stale(h.epoch)) null else backend.translate(h.text, h.lang, ctx, cancel) }
                    }
                } catch (e: ApiException) {
                    if (e.fatal) { events.onTranslateFailed(h.id, h.text); fail(e); continue }
                } catch (e: IOException) { /* reported below */ }
                val km: String? = khmer?.takeIf { it.isNotEmpty() }
                val speakable = km?.takeIf { it.isNotEmpty() }?.let { if (opts.spellNumbers()) KhmerNumbers.speakable(it) else it }
                synchronized(speakLock) {
                    val current = synchronized(lock) {
                        val ok = !closed && !fatal && h.epoch == epoch
                        if (ok && km != null && speakable != null) {
                            context.add(h.text to km); while (context.size > 6) context.removeAt(0)
                            lastKhmer = km; lastSpeakable = speakable
                        }
                        ok
                    }
                    if (!current) return@synchronized // the clip changed (or skip) while this was being translated
                    if (km == null || speakable == null) { events.onTranslateFailed(h.id, h.text); return@synchronized }
                    events.onTranslated(h.id, km)
                    speech.enqueue(h.id, speakable)
                }
            }
        } catch (_: InterruptedException) { /* closed */ }
    }
}
