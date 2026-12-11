package com.chandyhack.khmerlive.core

import kotlin.math.roundToInt

object Ssml {
    fun escape(s: String): String = buildString {
        for (c in s) when (c) {
            '&' -> append("&amp;"); '<' -> append("&lt;"); '>' -> append("&gt;"); '"' -> append("&quot;"); '\'' -> append("&apos;")
            else -> if (c >= ' ' || c == '\n') append(c)
        }
    }

    /** "+20%" / "-10%" / "+0%" — Azure's relative prosody rate. */
    fun ratePercent(rate: Double): String {
        val p = ((rate.coerceIn(0.5, 2.0) - 1) * 100).roundToInt()
        return (if (p >= 0) "+" else "") + p + "%"
    }

    /** [pitchPct] (3.6): documented relative prosody pitch for a second speaker of the same kind; 0 = the voice as it is. */
    fun khmer(text: String, voice: String, rate: Double, pitchPct: Int = 0, expr: String = ""): String {
        // 3.9: a raised or soft line gets a small pitch/rate change (Turns.prosody); loudness stays levelled by VoiceLeveler
        val (ep, er) = Turns.prosody(expr)
        val p = (pitchPct + ep).coerceIn(-12, 12)
        @Suppress("NAME_SHADOWING") val rate = rate * er
        val pitch = if (p == 0) "" else " pitch=\"${if (p > 0) "+" else ""}$p%\""
        return "<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" xml:lang=\"km-KH\">" +
            "<voice name=\"${escape(voice)}\"><prosody rate=\"${ratePercent(rate)}\"$pitch>${escape(text)}</prosody></voice></speak>"
    }
}
