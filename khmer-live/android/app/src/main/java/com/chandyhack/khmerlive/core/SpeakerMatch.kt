package com.chandyhack.khmerlive.core

import kotlin.math.abs
import kotlin.math.ln
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt
import kotlin.math.sqrt

/**
 * Smart Dubbing (3.6): which Khmer voice should say a sentence, judged from how the ORIGINAL speaker sounds.
 * The same logic as app/src/core/speaker.ts (keep the two in step; the tests use the same signals).
 *
 * Local arithmetic on the recording that goes to speech recognition anyway: no request, nothing stored.
 * It measures the pitch of the voiced parts: lower → the male-sounding Khmer voice, higher → the female-sounding
 * one. It describes how a voice SOUNDS; it never knows who speaks or what a person's gender is.
 * Temporary speakers (median pitch about two semitones apart) live in memory for this session only.
 * Music, effects, noise, overlapping voices and very short recordings are "uncertain" and never change the voice.
 */
class SpeakerObs(
    val frames: Int, val voicedFrames: Int, val f0: Double, val spreadSt: Double,
    val reliable: Boolean, val cls: String?, /** "low" | "high" | null */
    /** 0–1 from the pitch only (distance from the boundary × amount of voiced sound). Not a probability. */
    val confidence: Double,
    /** "" | too_short | unvoiced | steady_tone | scattered | between */
    val reason: String,
    /** 3.9: loudness of the louder parts (90th percentile of 40 ms steps) in dBFS; -120 = silence. Only compared within a scene. */
    val levelDb: Double = -120.0,
)

/** The Khmer voice of one sentence. */
class VoiceStyle(
    val gender: String, val pitchPct: Int, val speaker: Int,
    /** true = chosen from the sound; false = the fixed (or fallback) voice */
    val matched: Boolean, val held: Boolean, val confidence: Double?, val reason: String,
    /** 3.9: "" | raised | soft — delivery compared with this scene, from loudness only */
    val expr: String = "",
) {
    companion object { fun fixed(gender: String) = VoiceStyle(if (gender == "male") "male" else "female", 0, 0, false, false, null, "fixed") }
}

/** 3.9 Smart Dubbing 2.0: speaker turns inside a recording and raised/soft delivery. Same numbers as app/src/core/speaker.ts. */
object Turns {
    const val GAP_MS = 200
    const val MIN_BEFORE_S = 1.2
    const val MIN_AFTER_S = 0.8
    const val MAX_PER_MIN = 6
    private const val CONFIDENCE = 0.4
    const val EXPR_RAISED_DB = 6.0
    const val EXPR_SOFT_DB = -8.0

    /** Did the speaker change at a gap? Anything uncertain → no (a wrong cut costs a request; a missed one keeps 3.6 behaviour). */
    fun changed(before: SpeakerObs, after: SpeakerObs): Boolean {
        if (!before.reliable || !after.reliable) return false
        val kinds = before.cls != null && after.cls != null && before.cls != after.cls
        if (min(before.confidence, after.confidence) < CONFIDENCE && !kinds) return false
        if (kinds) return min(before.confidence, after.confidence) >= 0.25
        return abs(SpeakerAnalysis.st(before.f0, after.f0)) >= SpeakerTracker.CONTRAST_ST
    }

    /** Small, documented SSML prosody changes (pitch %, rate factor); the two voices stay the same voices. */
    fun prosody(expr: String): Pair<Int, Double> = when (expr) { "raised" -> 4 to 1.06; "soft" -> -3 to 0.94; else -> 0 to 1.0 }
}

/** Sliding one-minute budget for turn cuts (free recognisers' requests per minute). */
class TurnBudget(private val max: Int = Turns.MAX_PER_MIN) {
    private val at = ArrayDeque<Long>()
    @Synchronized fun take(now: Long): Boolean {
        while (at.isNotEmpty() && now - at.first() >= 60_000) at.removeFirst()
        if (at.size >= max) return false
        at.addLast(now); return true
    }
}

object SpeakerAnalysis {
    private const val RATE = 8000
    private const val WIN = 320
    private const val HOP = 160
    private const val LAG_MIN = 20
    private const val LAG_MAX = 123
    const val BOUNDARY_HZ = 165.0
    const val LOW_MAX_HZ = 150.0
    const val HIGH_MIN_HZ = 180.0
    fun st(a: Double, b: Double): Double = 12 * ln(a / b) / ln(2.0)

    /** [pcm]: PCM16LE mono at [rate] (16000 is halved, 8000 used as it is). */
    fun analyze(pcm: ByteArray, rate: Int = 16000): SpeakerObs {
        val step = if (rate >= 16000) (rate.toDouble() / RATE).roundToInt() else 1
        val samples = pcm.size / 2
        val n = samples / step
        val x = FloatArray(n)
        var mean = 0.0
        for (i in 0 until n) {
            var a = 0
            for (k in 0 until step) { val o = (i * step + k) * 2; a += (pcm[o].toInt() and 0xff) or (pcm[o + 1].toInt() shl 8) }
            x[i] = a.toFloat() / step / 32768f; mean += x[i]
        }
        mean /= max(1, n)
        for (i in 0 until n) x[i] -= mean.toFloat()

        val total = max(0, (n - WIN - LAG_MAX) / HOP + if (n - WIN - LAG_MAX >= 0) 1 else 0)
        val rms = FloatArray(total)
        for (f in 0 until total) { var e = 0.0; val o = f * HOP; for (i in 0 until WIN) e += x[o + i] * x[o + i]; rms[f] = sqrt(e / WIN).toFloat() }
        val sorted = rms.sortedArray()
        val loud = if (sorted.isNotEmpty()) sorted[(sorted.size * 0.9).toInt().coerceAtMost(sorted.size - 1)] else 0f
        val gate = max(0.004f, loud * 0.12f)
        val levelDb = if (loud > 0) (20 * kotlin.math.log10(loud.toDouble()) * 10).roundToInt() / 10.0 else -120.0

        val f0s = ArrayList<Double>()
        var frames = 0
        val corr = FloatArray(LAG_MAX + 2)
        for (f in 0 until total) {
            if (rms[f] < gate) continue
            frames++
            val o = f * HOP
            var e0 = 0.0
            for (i in 0 until WIN) e0 += x[o + i] * x[o + i]
            var best = 0f
            for (l in LAG_MIN - 1..LAG_MAX + 1) {
                var c = 0.0; var e1 = 0.0
                for (i in 0 until WIN) { val b = x[o + i + l]; c += x[o + i] * b; e1 += b * b }
                val v = if (e1 > 0 && e0 > 0) (c / sqrt(e0 * e1)).toFloat() else 0f
                corr[l] = v
                if (l in LAG_MIN..LAG_MAX && v > best) best = v
            }
            if (best < 0.62f) continue
            var lag = 0
            for (l in LAG_MIN..LAG_MAX) if (corr[l] >= best * 0.88f && corr[l] >= corr[l - 1] && corr[l] >= corr[l + 1]) { lag = l; break }
            if (lag == 0) continue
            val a = corr[lag - 1].toDouble(); val b = corr[lag].toDouble(); val c = corr[lag + 1].toDouble()
            val d = a - 2 * b + c
            val fine = lag + if (d < 0) 0.5 * (a - c) / d else 0.0
            f0s.add(RATE / fine)
        }
        fun none(reason: String, f0: Double = 0.0, spread: Double = 0.0) = SpeakerObs(frames, f0s.size, f0, spread, false, null, 0.0, reason, levelDb)
        if (f0s.size < 12) return none(if (frames < 12) "too_short" else "unvoiced")
        f0s.sort()
        fun q(p: Double) = f0s[min(f0s.size - 1, (f0s.size * p).toInt())]
        val f0 = q(0.5); val spread = st(q(0.75), q(0.25))
        if (f0s.size.toDouble() / max(1, frames) < 0.2) return none("unvoiced", f0, spread)
        if (spread < 0.2 && f0s.size >= 40) return none("steady_tone", f0, spread)
        if (spread > 9) return none("scattered", f0, spread)
        val cls = if (f0 < LOW_MAX_HZ) "low" else if (f0 > HIGH_MIN_HZ) "high" else null
        val conf = min(1.0, abs(st(f0, BOUNDARY_HZ)) / 5) * min(1.0, f0s.size / 30.0) * min(1.0, f0s.size.toDouble() / frames / 0.4)
        return SpeakerObs(frames, f0s.size, f0, spread, true, cls, (conf * 100).roundToInt() / 100.0, if (cls != null) "" else "between", levelDb)
    }
}

/** One per translation session. Memory only. Not thread-safe by itself: callers observe in the order heard. */
class SpeakerTracker(private var fallback: String, private val variants: Boolean = true) {
    private class Cluster(val id: Int, var logF0: Double, val cls: String, var count: Int, var lastAt: Long, val pitchPct: Int)
    class Stats(val speakers: Int, val switches: Int, val observations: Int, val uncertain: Int, val lastF0: Int, val lastConfidence: Double?, val lastReason: String, val current: Int)

    private val clusters = ArrayList<Cluster>()
    private var nextId = 1
    private var current: Cluster? = null
    private var pending = 0
    private var lastReliableAt = 0L
    private var switches = 0; private var observations = 0; private var uncertain = 0
    private var lastF0 = 0; private var lastConfidence: Double? = null; private var lastReason = ""

    fun setFallback(g: String) { fallback = if (g == "male") "male" else "female" }
    fun stats() = Stats(clusters.size, switches, observations, uncertain, lastF0, lastConfidence, lastReason, current?.id ?: 0)
    fun reset() { clusters.clear(); current = null; pending = 0; lastReliableAt = 0; levelRef = null }

    private var levelRef: Double? = null
    private var curExpr = ""
    /** 3.9: raised / soft against the scene's running level; whispers (no pitch) count too. */
    private fun expr(o: SpeakerObs): String {
        if (o.frames < 12 || o.levelDb <= -100) return ""
        val ref = levelRef
        levelRef = if (ref == null) o.levelDb else ref + (o.levelDb - ref) * 0.15
        if (ref == null) return ""
        val d = o.levelDb - ref
        return if (d >= Turns.EXPR_RAISED_DB && o.reliable) "raised" else if (d <= Turns.EXPR_SOFT_DB) "soft" else ""
    }

    private fun voiceOf(c: Cluster, o: SpeakerObs, held: Boolean) =
        VoiceStyle(if (c.cls == "low") "male" else "female", c.pitchPct, c.id, true, held, if (o.reliable) o.confidence else null, o.reason, curExpr)

    private fun keep(o: SpeakerObs, now: Long): VoiceStyle {
        pending = 0
        current?.let { if (now - lastReliableAt <= HOLD_MS) return voiceOf(it, o, true) }
        current = null
        return VoiceStyle(fallback, 0, 0, false, false, if (o.reliable) o.confidence else null, o.reason)
    }

    /** [turn] (3.9): the recording starts right after a detected change of speaker, so a change of voice needs no second recording. */
    fun observe(obs: SpeakerObs, now: Long, turn: Boolean = false): VoiceStyle {
        curExpr = expr(obs)
        var o = obs
        observations++; lastF0 = o.f0.roundToInt(); lastConfidence = if (o.reliable) o.confidence else null; lastReason = o.reason
        clusters.removeAll { it !== current && now - it.lastAt >= FORGET_MS }
        if (!o.reliable) { uncertain++; return keep(o, now) }
        val logF0 = ln(o.f0) / ln(2.0)
        // a pitch between "low" and "high" is judged against the speakers already heard in this scene
        if (o.cls == null) {
            fun far(c: Cluster) = (logF0 - c.logF0) * 12
            val aboveLow = clusters.any { it.cls == "low" && far(it) >= CONTRAST_ST }
            val belowHigh = clusters.any { it.cls == "high" && far(it) <= -CONTRAST_ST }
            if (aboveLow && !belowHigh) o = SpeakerObs(o.frames, o.voicedFrames, o.f0, o.spreadSt, true, "high", max(o.confidence, CONTRAST_CONFIDENCE), "", o.levelDb)
            else if (belowHigh && !aboveLow) o = SpeakerObs(o.frames, o.voicedFrames, o.f0, o.spreadSt, true, "low", max(o.confidence, CONTRAST_CONFIDENCE), "", o.levelDb)
        }
        var near: Cluster? = null; var dist = Double.MAX_VALUE
        for (c in clusters) { val d = abs(logF0 - c.logF0) * 12; if (d < dist) { dist = d; near = c } }
        var target: Cluster? = near?.takeIf { dist <= SAME_SPEAKER_ST && (o.cls == null || o.cls == it.cls) }
        var created = false
        val cls = o.cls
        if (target == null && cls != null) {
            val same = clusters.filter { it.cls == cls }
            if (o.confidence >= NEW_SPEAKER_CONFIDENCE && clusters.size < MAX_SPEAKERS) {
                val used = same.map { it.pitchPct }.toSet()
                val first = same.firstOrNull()
                val prefer = if (first != null && logF0 < first.logF0) listOf(-VARIANT_PCT, VARIANT_PCT) else listOf(VARIANT_PCT, -VARIANT_PCT)
                val pitch = if (!variants || first == null) 0 else prefer.firstOrNull { it !in used } ?: 0
                target = Cluster(nextId++, logF0, cls, 0, now, pitch)
                created = true
            } else if (same.isNotEmpty()) target = same.minByOrNull { abs(logF0 - it.logF0) }
        }
        if (target == null) { uncertain++; return keep(o, now) }
        lastReliableAt = now
        val cur = current
        if (target !== cur && cur != null) {
            val sure = turn || o.confidence >= SWITCH_CONFIDENCE || pending == target.id || (created && pending == -1)
            if (!sure) { pending = if (created) -1 else target.id; if (created) nextId--; return voiceOf(cur, o, true) }
        }
        pending = 0
        if (created) clusters.add(target)
        target.logF0 += (logF0 - target.logF0) * (if (target.count > 0) 0.2 else 1.0)
        target.count++; target.lastAt = now
        if (cur != null && cur !== target) switches++
        current = target
        return voiceOf(target, o, false)
    }

    companion object {
        const val SAME_SPEAKER_ST = 2.0
        const val HOLD_MS = 20_000L
        const val MAX_SPEAKERS = 6
        const val VARIANT_PCT = 6
        const val SWITCH_CONFIDENCE = 0.45
        const val NEW_SPEAKER_CONFIDENCE = 0.35
        const val FORGET_MS = 10 * 60_000L
        const val CONTRAST_ST = 5.0
        const val CONTRAST_CONFIDENCE = 0.5
    }
}

/**
 * The voice-matching choice applied to the Standard pipeline: "auto" / "original" analyse each recording
 * (the Standard engine cannot imitate a voice, so "original" is Smart Dubbing here); "male" / "female" are fixed.
 */
class SmartDubbing(
    private val mode: () -> String, private val fixedGender: () -> String,
    private val clock: () -> Long = System::currentTimeMillis,
    private val onDecision: (style: VoiceStyle, stats: SpeakerTracker.Stats, analysisMs: Double, auto: Boolean) -> Unit = { _, _, _, _ -> },
) {
    class Analysis(val obs: SpeakerObs, val ms: Double, val turn: Boolean = false)
    private val tracker = SpeakerTracker(fixedGender())

    fun auto(): Boolean = mode().let { it == "auto" || it == "original" }
    fun gender(): String = mode().let { if (it == "male" || it == "female") it else fixedGender() }

    /** Pure arithmetic; may run on any thread, in parallel with recognition. null = matching is off. */
    fun analyze(pcm: ByteArray, turn: Boolean = false): Analysis? {
        if (!auto()) return null
        val t0 = System.nanoTime()
        val obs = SpeakerAnalysis.analyze(pcm)
        return Analysis(obs, ((System.nanoTime() - t0) / 100_000) / 10.0, turn)
    }

    /** Must be called in the order the recordings were made. */
    @Synchronized fun decide(a: Analysis?): VoiceStyle {
        val on = auto() && a != null
        tracker.setFallback(gender())
        val style = if (on) tracker.observe(a!!.obs, clock(), a.turn) else VoiceStyle.fixed(gender())
        onDecision(style, tracker.stats(), a?.ms ?: 0.0, on)
        return style
    }

    @Synchronized fun reset() = tracker.reset()
}
