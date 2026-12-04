package com.chandyhack.khmerlive.core

/**
 * Real timings of the live pipeline (3.4), measured on the device while it runs — the numbers the
 * Diagnostics screen shows. Times only: never a word of what was heard or translated.
 *
 * One sample per sentence that reached the voice:
 *   segment cut (a recording is complete) → recognised → translated → first audio ready → voice starts.
 */
class LatencyTracker(private val clock: () -> Long = System::currentTimeMillis, private val keep: Int = 30) {
    class Sample(
        val audioMs: Long, val sttMs: Long, val sttProviderMs: Long?, val orderWaitMs: Long,
        val translateMs: Long, val translateFirstMs: Long?, val translateProviderMs: Long?,
        val voiceMs: Long, val queueMs: Long, val totalMs: Long,
    )

    private class Open(val cutAt: Long, val audioMs: Long) {
        var sttMs = 0L; var sttProviderMs: Long? = null; var sttDoneAt = 0L
        var translateStartAt = 0L; var translateMs = 0L; var translateFirstMs: Long? = null; var translateProviderMs: Long? = null
        var voiceMs = -1L; var readyAt = 0L
    }

    private val open = HashMap<Int, Open>()
    private val done = ArrayDeque<Sample>()
    private var sentences = 0

    @Synchronized fun cut(id: Int, audioMs: Long) { if (open.size > 200) open.clear(); open[id] = Open(clock(), audioMs) }
    @Synchronized fun stt(id: Int, ms: Long, providerMs: Long?) { open[id]?.let { it.sttMs = ms; it.sttProviderMs = providerMs; it.sttDoneAt = clock() } }
    @Synchronized fun translateStart(id: Int) { open[id]?.translateStartAt = clock() }
    @Synchronized fun translated(id: Int, ms: Long, firstMs: Long?, providerMs: Long?) { open[id]?.let { it.translateMs = ms; it.translateFirstMs = firstMs; it.translateProviderMs = providerMs } }
    @Synchronized fun voiceReady(id: Int, prepareMs: Long) { open[id]?.let { it.voiceMs = prepareMs; it.readyAt = clock() } }
    @Synchronized fun dropped(id: Int) { open.remove(id) }

    /** The voice starts this sentence now. */
    @Synchronized fun voiceStart(id: Int) {
        val o = open.remove(id) ?: return
        if (o.voiceMs < 0) return
        val now = clock()
        done.addLast(Sample(o.audioMs, o.sttMs, o.sttProviderMs, maxOf(0L, o.translateStartAt - o.sttDoneAt), o.translateMs, o.translateFirstMs, o.translateProviderMs,
            o.voiceMs, maxOf(0L, now - o.readyAt), maxOf(0L, now - o.cutAt)))
        while (done.size > keep) done.removeFirst()
        sentences++
    }

    @Synchronized fun reset() { open.clear(); done.clear(); sentences = 0 }

    class Summary(
        val sentences: Int, val samples: Int,
        val audioMs: Long?, val sttMs: Long?, val sttProviderMs: Long?, val orderWaitMs: Long?,
        val translateMs: Long?, val translateFirstMs: Long?, val translateProviderMs: Long?,
        val voiceMs: Long?, val queueMs: Long?, val totalMs: Long?, val totalWorstMs: Long?, val lastTotalMs: Long?,
    )

    /** Medians of the last [keep] sentences (a median is not moved by one slow request). */
    @Synchronized fun summary(): Summary {
        fun med(f: (Sample) -> Long?): Long? {
            val v = done.mapNotNull(f).sorted()
            return if (v.isEmpty()) null else v[v.size / 2]
        }
        return Summary(sentences, done.size, med { it.audioMs }, med { it.sttMs }, med { it.sttProviderMs }, med { it.orderWaitMs },
            med { it.translateMs }, med { it.translateFirstMs }, med { it.translateProviderMs }, med { it.voiceMs }, med { it.queueMs },
            med { it.totalMs }, done.maxOfOrNull { it.totalMs }, done.lastOrNull()?.totalMs)
    }
}
