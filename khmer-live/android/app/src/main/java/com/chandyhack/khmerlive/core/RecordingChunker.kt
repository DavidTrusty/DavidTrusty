package com.chandyhack.khmerlive.core

/**
 * How long a recording may get before it is sent even though nobody paused. Shorter = the Khmer
 * voice follows sooner; longer = fewer requests, so the daily free allowance lasts longer.
 * Same numbers as PACE in app/src/engine/phpProviders.ts, except the BALANCED pause (see below).
 */
enum class Pace(val max: Double, val min: Double, val pauseMs: Int) {
    // 3.4: BALANCED cuts at a 300 ms pause (was 400): the Khmer voice starts 0.1 s sooner after each phrase.
    // The minimum length is NOT lowered: shorter recordings mean more requests than the free recognisers allow per minute.
    FAST(4.0, 1.5, 300), BALANCED(6.0, 2.5, 300), SAVER(9.0, 4.0, 500);

    companion object { fun of(s: String?): Pace = entries.firstOrNull { it.name.equals(s, true) } ?: BALANCED }
}

/**
 * Port of the cutting logic of WhisperHttpStt (app/src/engine/phpProviders.ts): turns a continuous
 * 16 kHz PCM16 stream into short recordings.
 *  - a recording ends at the first pause once it has a minimum length, or after a long pause
 *    whatever its length (the last words before a silence never wait);
 *  - when nobody pauses it is cut at the quietest 100 ms of the last 1.5 s before the pace limit;
 *  - recordings without at least 300 ms of sound, or shorter than 0.4 s, are not sent at all;
 *  - [stretch] > 1 makes recordings longer when the day's allowance runs low.
 * Not thread-safe: call from the capture thread only.
 */
class RecordingChunker(
    private val pace: () -> Pace,
    /** RMS above which a 100 ms window counts as sound */
    private val voicedThreshold: Double = 0.008,
    /**
     * 3.9 Smart Dubbing 2.0 (automatic voice matching only): given the voice before and after a short gap, true when
     * the speaker changed there — the recording is then cut at the gap so each line gets its own voice. null = off.
     */
    private val turnCheck: ((before: ByteArray, after: ByteArray) -> Boolean)? = null,
    private val onRecording: (ByteArray) -> Unit,
) {
    @Volatile var stretch: Double = 1.0
    /** true while [onRecording] runs for a recording that starts right after a detected change of speaker */
    var startsNewTurn = false
        private set
    /** recordings cut at a change of speaker (diagnostics) */
    var turnCuts = 0
        private set
    private var gapAt = 0
    private var nextTurn = false

    private var buf = ByteArray(Pcm.BYTES_PER_SEC * 12)
    private var bytes = 0
    private var quietMs = 0
    private var voicedMs = 0

    val bufferedBytes: Int get() = bytes

    private fun maxSeconds() = minOf(25.0, pace().max * stretch)
    private fun minSeconds() = minOf(10.0, pace().min * stretch)

    fun write(pcm: ByteArray, len: Int = pcm.size) {
        if (bytes + len > buf.size) buf = buf.copyOf(maxOf(buf.size * 2, bytes + len))
        System.arraycopy(pcm, 0, buf, bytes, len)
        val startAt = bytes
        bytes += len
        var o = 0
        while (o < len) {
            if (Pcm.rms(pcm, o, minOf(len, o + Pcm.WINDOW)) > voicedThreshold) {
                // 3.9: voice resumes after a short gap → maybe another speaker; judged once enough of the new voice is heard
                if (quietMs >= Turns.GAP_MS && startAt + o >= Turns.MIN_BEFORE_S * Pcm.BYTES_PER_SEC) gapAt = (startAt + o) and 1.inv()
                voicedMs += 100; quietMs = 0
            } else quietMs += 100
            o += Pcm.WINDOW
        }
        val check = turnCheck
        if (gapAt > 0 && bytes - gapAt >= Turns.MIN_AFTER_S * Pcm.BYTES_PER_SEC) {
            val at = gapAt; gapAt = 0
            if (check != null) {
                val win = (2.5 * Pcm.BYTES_PER_SEC).toInt() and 1.inv()
                val before = buf.copyOfRange(maxOf(0, at - win) and 1.inv(), at)
                val after = buf.copyOfRange(at, minOf(bytes, at + win) and 1.inv())
                if (check(before, after)) { turnCuts++; flush(at, turn = true); return }
            }
        }
        val seconds = bytes.toDouble() / Pcm.BYTES_PER_SEC
        if ((quietMs >= pace().pauseMs && seconds >= minSeconds()) || quietMs >= 1500) flush(bytes)
        else if (seconds >= maxSeconds()) {
            // nobody paused: cut at the quietest moment of the last 1.5 seconds, to avoid splitting a word
            var best = bytes
            var bestE = Double.MAX_VALUE
            var p = maxOf(0, bytes - (1.5 * Pcm.BYTES_PER_SEC).toInt())
            while (p + Pcm.WINDOW <= bytes - Pcm.WINDOW) {
                val e = Pcm.rms(buf, p, p + Pcm.WINDOW)
                if (e < bestE) { bestE = e; best = p + Pcm.WINDOW / 2 }
                p += Pcm.WINDOW
            }
            val keepVoice = voicedMs
            flush(best and 1.inv())
            voicedMs = minOf(keepVoice, 300) // the remainder is the start of the next recording
        }
    }

    private fun flush(cut: Int, turn: Boolean = false) {
        val part = buf.copyOfRange(0, cut)
        System.arraycopy(buf, cut, buf, 0, bytes - cut)
        bytes -= cut
        val hadVoice = voicedMs >= 300
        voicedMs = 0; quietMs = 0; gapAt = 0
        val starts = nextTurn; nextTurn = turn
        if (turn) recount()
        if (!hadVoice || part.size < Pcm.BYTES_PER_SEC * 0.4) return // silence or noise: nothing to transcribe
        startsNewTurn = starts
        try { onRecording(part) } finally { startsNewTurn = false }
    }

    private fun recount() {
        voicedMs = 0; quietMs = 0
        var o = 0
        while (o < bytes) {
            if (Pcm.rms(buf, o, minOf(bytes, o + Pcm.WINDOW)) > voicedThreshold) { voicedMs += 100; quietMs = 0 } else quietMs += 100
            o += Pcm.WINDOW
        }
    }

    /** Throws away everything buffered (pause, stop). */
    fun reset() { bytes = 0; quietMs = 0; voicedMs = 0; gapAt = 0; nextTurn = false }

    /** A new clip started [tailBytes] ago: forget the audio before it, keep the start of the new clip. */
    fun keepTail(tailBytes: Int) {
        val keep = minOf(bytes, maxOf(0, tailBytes) and 1.inv())
        System.arraycopy(buf, bytes - keep, buf, 0, keep)
        bytes = keep
        gapAt = 0; nextTurn = false
        recount()
    }
}
