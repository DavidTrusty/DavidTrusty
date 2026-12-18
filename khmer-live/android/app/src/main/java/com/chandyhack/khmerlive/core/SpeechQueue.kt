package com.chandyhack.khmerlive.core

/**
 * Speaks sentences one after another, in the order given, each at most once, never two at a time.
 * A second thread prepares (synthesises) up to two sentences ahead so there is no gap between them.
 * When more speech is waiting than the [policy] tolerates, new sentences are prepared faster and,
 * if [dropAllowed], the audio of the oldest waiting sentences is dropped ([onSkip], subtitle stays).
 */
class SpeechQueue(
    private val voice: Voice,
    private val policy: BacklogPolicy,
    private val userRate: () -> Double,
    private val dropAllowed: () -> Boolean,
    private val onSkip: (id: Int, reason: String) -> Unit,
    private val onSpeaking: (Boolean) -> Unit,
    private val onNoVoice: (id: Int) -> Unit = {},
    private val clock: () -> Long = System::currentTimeMillis,
    private val metrics: LatencyTracker? = null,
    /** 3.9: the voice of sentence [id] starts now (floating subtitles appear with it) */
    private val onStart: (id: Int) -> Unit = {},
) {
    private enum class St { NEW, PREPARING, READY, NO_VOICE }
    private class Item(val id: Int, val text: String, var estMs: Long, val style: VoiceStyle? = null, val replay: Boolean = false) {
        var st = St.NEW
        var prepared: Voice.Prepared? = null
        @Volatile var dropped = false
    }

    private val lock = Object()
    private val waiting = ArrayDeque<Item>()
    private var current: Item? = null
    private var currentCancel: CancelToken? = null
    private var closed = false
    private var speaking = false
    private var currentStartedAt = 0L
    /** audio focus lent to another app for a moment: nothing new starts speaking until [hold] (false) */
    private var held = false

    private val synth = Thread({ synthLoop() }, "kl-synth").apply { isDaemon = true; start() }
    private val player = Thread({ playLoop() }, "kl-play").apply { isDaemon = true; start() }

    /**
     * Speech not yet finished, in ms: the waiting sentences plus what is left of the one being spoken.
     * Each sentence counts with its real audio length once the voice has prepared it (when the engine
     * knows it), before that with the estimate from its text.
     */
    fun lagMs(): Long = synchronized(lock) {
        waiting.sumOf { it.estMs } + (current?.let { maxOf(0L, it.estMs - (clock() - currentStartedAt)) } ?: 0L)
    }

    /** Number of sentences waiting (not counting the one being spoken). */
    fun waitingCount(): Int = synchronized(lock) { waiting.size }

    /**
     * Hold the voice (another app has audio focus for a moment): the sentence being spoken stops, and
     * nothing new starts until the hold ends. Sentences keep queueing; the backlog rules still apply.
     */
    fun hold(on: Boolean) {
        synchronized(lock) {
            if (held == on) return
            held = on
            if (on) currentCancel?.cancel()
            lock.notifyAll()
        }
    }

    fun enqueue(id: Int, text: String, style: VoiceStyle? = null) {
        val skipped = ArrayList<Int>()
        synchronized(lock) {
            if (closed) return
            waiting.addLast(Item(id, text, policy.estimateMs(text, userRate()), style))
            if (dropAllowed()) {
                // far behind: drop the audio of the oldest waiting sentences (never the newest, never the one being spoken)
                while (waiting.size > 1 && policy.mustDrop(waiting.sumOf { it.estMs } + (current?.estMs ?: 0))) {
                    val old = waiting.removeFirst(); old.dropped = true; skipped.add(old.id)
                }
            }
            lock.notifyAll()
        }
        skipped.forEach { onSkip(it, "catch_up") }
    }

    /** Speak [text] next, before anything else waiting (the listener asked to hear the last sentence again). */
    fun enqueueNext(id: Int, text: String, style: VoiceStyle? = null) {
        synchronized(lock) {
            if (closed) return
            waiting.addFirst(Item(id, text, policy.estimateMs(text, userRate()), style, replay = true))
            lock.notifyAll()
        }
    }

    /** Forget everything not yet started (the listener moved to another clip). The sentence being spoken finishes. */
    fun clearWaiting(reason: String = "transition") {
        val skipped = synchronized(lock) { val ids = waiting.map { it.dropped = true; it.id }; waiting.clear(); lock.notifyAll(); ids }
        skipped.forEach { onSkip(it, reason) }
    }

    /** Silence now: also stops the sentence being spoken (pause, stop). */
    fun stopNow() {
        synchronized(lock) { waiting.forEach { it.dropped = true }; waiting.clear(); currentCancel?.cancel(); lock.notifyAll() }
    }

    fun close() {
        synchronized(lock) { closed = true }
        stopNow()
        synth.interrupt(); player.interrupt()
    }

    private fun synthLoop() {
        try {
            while (true) {
                val item: Item
                val lag: Long
                synchronized(lock) {
                    var next: Item? = null
                    while (!closed) {
                        // prepare at most the first two waiting sentences ahead of the player
                        next = waiting.take(2).firstOrNull { it.st == St.NEW }
                        if (next != null) break
                        lock.wait()
                    }
                    if (closed) return
                    item = next!!
                    item.st = St.PREPARING
                    lag = waiting.sumOf { it.estMs } + (current?.estMs ?: 0) - item.estMs
                }
                val rate = userRate() * policy.boost(lag)
                val t0 = clock()
                // 4.2: a replay may reuse the audio kept for this text (VoiceRouter cache), whatever speed it was made at
                val p = if (item.replay) voice.prepareReplay(item.text, rate, item.style) else voice.prepare(item.text, rate, item.style) // never throws
                if (p != null) metrics?.voiceReady(item.id, clock() - t0) else metrics?.dropped(item.id)
                synchronized(lock) {
                    item.prepared = p
                    item.st = if (p != null) St.READY else St.NO_VOICE
                    // the real length of the audio replaces the estimate (it already includes the speed-up)
                    p?.durationMs?.takeIf { it > 0 }?.let { item.estMs = it }
                    lock.notifyAll()
                }
            }
        } catch (_: InterruptedException) { /* closed */ }
    }

    private fun playLoop() {
        try {
            while (true) {
                val item: Item
                val cancel = CancelToken()
                synchronized(lock) {
                    while (!closed && (held || waiting.isEmpty() || waiting.first().st == St.NEW || waiting.first().st == St.PREPARING)) {
                        if (waiting.isEmpty() && speaking) { speaking = false; lock.notifyAll(); notifySpeaking(false) }
                        lock.wait()
                    }
                    if (closed) { if (speaking) { speaking = false; notifySpeaking(false) }; return }
                    item = waiting.removeFirst()
                    current = item; currentCancel = cancel; currentStartedAt = clock()
                    lock.notifyAll()
                }
                val p = item.prepared
                if (p != null) {
                    if (!speaking) { speaking = true; notifySpeaking(true) }
                    metrics?.voiceStart(item.id)
                    try { onStart(item.id) } catch (_: Exception) { }
                    voice.play(p, cancel)
                } else onNoVoice(item.id)
                synchronized(lock) { current = null; currentCancel = null; lock.notifyAll() }
            }
        } catch (_: InterruptedException) { /* closed */ }
    }

    private fun notifySpeaking(on: Boolean) { try { onSpeaking(on) } catch (_: Exception) { } }
}
