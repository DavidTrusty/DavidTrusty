package com.chandyhack.khmerlive.core

import org.junit.Assert.*
import org.junit.Test

class SpeechDedupeTest {
    private var now = 0L
    private val d = SpeechDedupe(4, 8_000) { now }

    @Test fun normalisesCasePunctuationAndSpace() {
        assertEquals("thank you", SpeechDedupe.normalise("  Thank   you!! "))
        assertEquals("thank you", SpeechDedupe.normalise("THANK, you…"))
        assertEquals("សួស្តី បាទ", SpeechDedupe.normalise("សួស្តី។ បាទ៖"))
        assertEquals("", SpeechDedupe.normalise(" ... "))
    }

    @Test fun whisperStyleRepeatsAreDropped() {
        assertFalse(d.isRepeat("Thank you.", "អរគុណ។"))
        now += 2_000
        assertTrue(d.isRepeat("thank you", "អរគុណ")) // the same phrase from the overlapping recording
        assertTrue(d.isRepeat("Thank you!", "អរគុណច្រើន")) // same source, slightly different Khmer
        assertTrue(d.isRepeat("Thanks", "អរគុណ។")) // different source words, same Khmer sentence
        assertFalse(d.isRepeat("Please subscribe to the channel.", "សូមចុចជាវឆានែល។"))
    }

    @Test fun onlyWithinEightSecondsAndTheLastFour() {
        assertFalse(d.isRepeat("a one", "ក"))
        now += 8_001
        assertFalse(d.isRepeat("a one", "ក")) // long enough ago: said again
        for ((i, w) in listOf("b two", "c three", "d four", "e five").withIndex()) { now += 100; assertFalse(d.isRepeat(w, "ខ$i")) }
        now += 100
        assertFalse(d.isRepeat("a one", "ក")) // pushed out by four newer sentences
        assertTrue(d.isRepeat("e five", "x"))
    }

    @Test fun emptyTextIsNeverARepeatAndClearForgets() {
        assertFalse(d.isRepeat("", "")); assertFalse(d.isRepeat("...", "។"))
        assertFalse(d.isRepeat("hello", "សួស្តី"))
        d.clear()
        assertFalse(d.isRepeat("hello", "សួស្តី"))
    }
}
