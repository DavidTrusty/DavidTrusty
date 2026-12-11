package com.chandyhack.khmerlive.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Same cases as app/src/core/glossary.test.ts: the phone and the web app send the same terms. */
class GlossaryTest {
    private val g = listOf("Élysée = វិមានអេលីហ្សេ", "Hun Manet = ហ៊ុន ម៉ាណែត", "ASEAN = អាស៊ាន", "art = សិល្បៈ", "ASEAN = duplicate", "bad line", "= nothing").joinToString("\n")

    @Test fun parsesAndSkipsBrokenLines() = assertEquals(listOf("Élysée", "Hun Manet", "ASEAN", "art", "ASEAN"), Glossary.parse(g).map { it.src })

    @Test fun latinWholeWordsOnly() {
        assertTrue(Glossary.occurs("art", "the art of war"))
        assertFalse(Glossary.occurs("art", "they started early"))
        assertEquals("Élysée = វិមានអេលីហ្សេ", Glossary.relevant(g, "They started at the Élysée."))
    }

    @Test fun khmerAsWrittenAndTranslationSide() {
        assertEquals("ASEAN = អាស៊ាន", Glossary.relevant(g, "ប្រជុំអាស៊ាននៅថ្ងៃនេះ"))
        assertEquals("Hun Manet = ហ៊ុន ម៉ាណែត", Glossary.relevant(g, "Prime minister HUN MANET said"))
    }

    @Test fun duplicatesAndEmpty() {
        assertEquals("ASEAN = អាស៊ាន", Glossary.relevant(g, "asean asean"))
        assertEquals("", Glossary.relevant(g, ""))
        assertEquals("", Glossary.relevant(g, "nothing relevant here"))
    }

    @Test fun neverAboveTheCap() {
        val many = (0 until 600).joinToString("\n") { "term$it = ពាក្យ$it" }
        val text = (0 until 600).joinToString(" ") { "term$it" }
        val out = Glossary.relevant(many, text)
        assertTrue(out.length <= Glossary.SEND_CHARS)
        assertTrue(out.startsWith("term0 = ពាក្យ0"))
    }
}
