package com.chandyhack.khmerlive.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class TextIntakeTest {
    @Test fun selectedOrCopiedTextIsTrimmedAndCapped() {
        assertEquals("Bonjour", TextIntake.clean("  Bonjour \n"))
        assertEquals(TextIntake.MAX, TextIntake.clean("a".repeat(9000))!!.length)
        assertEquals("សួស្តី", TextIntake.clean("សួស្តី"))
    }

    @Test fun nothingToTranslateIsNull() {
        assertNull(TextIntake.clean(null)); assertNull(TextIntake.clean("   ")); assertNull(TextIntake.clean("— … !"))
    }
}
