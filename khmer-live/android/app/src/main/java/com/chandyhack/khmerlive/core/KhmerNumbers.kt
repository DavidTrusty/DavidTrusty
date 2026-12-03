package com.chandyhack.khmerlive.core

import java.math.BigInteger

/**
 * Port of app/src/core/khmerNumbers.ts. Makes text easier for a Khmer voice to pronounce: digits
 * (Arabic or Khmer) become Khmer number words and a few symbols are spelled out. Only the text sent
 * to speech synthesis is changed; subtitles keep the digits.
 */
object KhmerNumbers {
    private val ONES = arrayOf("សូន្យ", "មួយ", "ពីរ", "បី", "បួន", "ប្រាំ", "ប្រាំមួយ", "ប្រាំពីរ", "ប្រាំបី", "ប្រាំបួន")
    private val TENS = arrayOf("", "ដប់", "ម្ភៃ", "សាមសិប", "សែសិប", "ហាសិប", "ហុកសិប", "ចិតសិប", "ប៉ែតសិប", "កៅសិប")
    private const val KH_DIGITS = "០១២៣៤៥៦៧៨៩"
    /** separators inside a number: . , space, no-break space, narrow no-break space */
    private const val SEP = """.,   """
    private const val D = """(?:\d|[០-៩])"""

    private fun below1000(n: Int): String {
        val sb = StringBuilder()
        val h = n / 100; val t = (n % 100) / 10; val o = n % 10
        if (h > 0) sb.append(ONES[h]).append("រយ")
        if (t > 0) sb.append(TENS[t])
        if (o > 0) sb.append(ONES[o])
        return sb.toString()
    }

    private val GROUPS = listOf(
        BigInteger("1000000000000") to "ទ្រីលាន", BigInteger("1000000000") to "ប៊ីលាន", BigInteger("1000000") to "លាន",
    )

    /** Integer to Khmer words, using the everyday groups ម៉ឺន (10⁴) and សែន (10⁵) below a million. */
    fun khmerInt(n: BigInteger): String {
        var v = n
        if (v.signum() == 0) return ONES[0]
        if (v.signum() < 0) return "ដក" + khmerInt(v.negate())
        val sb = StringBuilder()
        for ((size, word) in GROUPS) {
            if (v >= size) { sb.append(khmerInt(v.divide(size))).append(word); v = v.mod(size) }
        }
        val rest = v.toInt()
        val sen = rest / 100_000; val meun = (rest % 100_000) / 10_000; val poan = (rest % 10_000) / 1000
        if (sen > 0) sb.append(ONES[sen]).append("សែន")
        if (meun > 0) sb.append(ONES[meun]).append("ម៉ឺន")
        if (poan > 0) sb.append(ONES[poan]).append("ពាន់")
        sb.append(below1000(rest % 1000))
        return sb.toString()
    }

    fun khmerInt(n: Long): String = khmerInt(BigInteger.valueOf(n))

    private fun toArabic(s: String): String = buildString {
        for (c in s) { val i = KH_DIGITS.indexOf(c); append(if (i >= 0) ('0' + i) else c) }
    }

    private val GROUPED = Regex("""^\d{1,3}([$SEP]\d{3})+$""")
    private val DECIMAL = Regex("""^(\d+)[.,](\d+)$""")
    private val ALL_DIGITS = Regex("""^\d+$""")

    fun khmerNumber(raw: String): String {
        val s = toArabic(raw)
        // thousands separators: "1,234,567" / "1 234 567" / "1.234.567"; decimal: "3.5" or "3,5"
        var intPart = s
        var frac = ""
        if (GROUPED.matches(s)) intPart = s.replace(Regex("[$SEP]"), "")
        else DECIMAL.find(s)?.let { intPart = it.groupValues[1]; frac = it.groupValues[2] }
        if (!ALL_DIGITS.matches(intPart)) return raw
        // long digit strings (phone numbers, ids) and numbers with leading zeros are read digit by digit
        if (intPart.length > 15 || (intPart.length > 1 && intPart.startsWith("0"))) return intPart.map { ONES[it - '0'] }.joinToString(" ")
        var out = khmerInt(BigInteger(intPart))
        if (frac.isNotEmpty()) out += "ក្បៀស" + frac.map { ONES[it - '0'] }.joinToString("")
        return out
    }

    private val PERCENT = Regex("""(\d|[០-៩])\s*%""")
    private val DOLLAR = Regex("""(US)?\$\s*($D[\d០-៩.,]*)""")
    private val EURO_BEFORE = Regex("""€\s*($D[\d០-៩.,]*)""")
    private val EURO_AFTER = Regex("""($D[\d០-៩.,]*)\s*€""")
    private val NUMBER = Regex("""$D+(?:[$SEP]$D+)*""")
    private val SPACES = Regex("""\s{2,}""")

    fun speakable(text: String): String =
        text
            .replace(PERCENT, "$1 ភាគរយ")
            .replace(DOLLAR, "$2 ដុល្លារ")
            .replace(EURO_BEFORE, "$1 អឺរ៉ូ")
            .replace(EURO_AFTER, "$1 អឺរ៉ូ")
            .replace("៛", " រៀល")
            .replace(NUMBER) { khmerNumber(it.value) }
            .replace(SPACES, " ")
            .trim()
}
