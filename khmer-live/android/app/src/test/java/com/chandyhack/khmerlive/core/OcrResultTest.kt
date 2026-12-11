package com.chandyhack.khmerlive.core

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 3.8: what the on-device recogniser found → the page's OcrResult shape (app/src/tools/ocr.ts). */
class OcrResultTest {
    @Test fun boxesBecomeFractionsOfThePictureAndEmptyOrFlatBlocksAreDropped() {
        val j = JSONObject(OcrResult.json(true, "f1", "mlkit", "latin", 42, 1000, 500, listOf(
            OcrResult.Block("  EXIT  ", "en", 100, 50, 300, 150, 1),
            OcrResult.Block("Sortie\nde secours", "fr-FR", 600, 400, 400, 300, 2), // corners given in reverse
            OcrResult.Block("   ", "en", 0, 0, 10, 10, 1),
            OcrResult.Block("flat", "en", 10, 10, 10, 50, 1),
            OcrResult.Block("outside", "und", -50, -20, 2000, 900, 0),
        )))
        assertTrue(j.getBoolean("ok")); assertEquals("f1", j.getString("id")); assertEquals(42, j.getLong("ms"))
        val b = j.getJSONArray("blocks")
        assertEquals(3, b.length())
        assertEquals("EXIT", b.getJSONObject(0).getString("text"))
        assertEquals("[0.1,0.1,0.3,0.3]", b.getJSONObject(0).getJSONArray("box").toString())
        assertEquals("fr", b.getJSONObject(1).getString("lang"))
        assertEquals("[0.4,0.6,0.6,0.8]", b.getJSONObject(1).getJSONArray("box").toString())
        assertEquals(2, b.getJSONObject(1).getInt("lines"))
        assertEquals("[0,0,1,1]", b.getJSONObject(2).getJSONArray("box").toString().replace(".0", ""))
        assertEquals(1, b.getJSONObject(2).getInt("lines"))
        assertEquals("und", b.getJSONObject(2).getString("lang"))
    }

    @Test fun autoTriesLatinThenChineseAndRemembersWhatWorked() {
        assertEquals(listOf("latin", "chinese"), OcrResult.plan("auto", null))
        assertEquals(listOf("chinese", "latin"), OcrResult.plan("auto", "chinese"))
        assertEquals(listOf("korean"), OcrResult.plan("korean", "chinese"))
        assertEquals(4, OcrResult.signal("A1 - b,c!"))
    }

    @Test fun onlyPicturesAreAccepted() {
        assertEquals("AAAA", OcrResult.base64Of("data:image/jpeg;base64,AAAA"))
        assertEquals("AAAA", OcrResult.base64Of("AAAA"))
        assertNull(OcrResult.base64Of("data:text/html;base64,AAAA"))
        assertNull(OcrResult.base64Of("data:image/jpeg;base64,<script>"))
        assertNull(OcrResult.base64Of(""))
        assertNull(OcrResult.base64Of(null))
    }

    @Test fun failuresSayWhyAndCarryNoText() {
        val j = JSONObject(OcrResult.json(false, "f2", "mlkit", "korean", 0, 0, 0, emptyList(), "model_unavailable"))
        assertFalse(j.getBoolean("ok")); assertEquals("model_unavailable", j.getString("error")); assertEquals(0, j.getJSONArray("blocks").length())
    }
}
