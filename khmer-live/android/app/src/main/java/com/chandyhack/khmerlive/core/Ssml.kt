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

    fun khmer(text: String, voice: String, rate: Double): String =
        "<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" xml:lang=\"km-KH\">" +
            "<voice name=\"${escape(voice)}\"><prosody rate=\"${ratePercent(rate)}\">${escape(text)}</prosody></voice></speak>"
}
