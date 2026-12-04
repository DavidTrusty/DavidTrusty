package com.chandyhack.khmerlive.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class FileNamesAndScriptTest {
    @Test fun exportNamesAreLatinOnly() {
        assertEquals("minutes-2026-12-04.docx", FileNames.safe("minutes 2026-12-04.docx", null))
        assertEquals("khmer-live.pdf", FileNames.safe("កិច្ចប្រជុំ", "application/pdf"))
        assertEquals("passwd.txt", FileNames.safe("../../passwd", "text/plain"))
        assertTrue(FileNames.safe("a".repeat(200) + ".docx", null).let { it.length <= 80 && it.endsWith(".docx") })
        assertEquals("application/octet-stream", FileNames.safeMime("text/html\r\nX: y"))
        assertEquals("application/pdf", FileNames.safeMime("application/pdf"))
    }

    @Test fun eventScriptsCannotBreakOut() {
        val s = NativeBridge.eventScript("media", """{"lastKhmer":"a\"); alert(1); (\"</script> "}""")!!
        assertTrue(s.startsWith("window.__klNative && window.__klNative.emit(\"media\", \""))
        assertFalse(s.contains("</script>"))
        assertFalse(s.contains(" "))
        // the JSON string literal decodes back to the original JSON
        val lit = s.substringAfter("\"media\", ").removeSuffix(")")
        assertEquals("""{"lastKhmer":"a\"); alert(1); (\"</script> "}""", org.json.JSONArray("[$lit]").getString(0))
        assertNull(NativeBridge.eventScript("x'); alert(1)//", "{}"))
        assertNull(NativeBridge.eventScript("", "{}"))
    }
}
