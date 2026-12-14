package com.chandyhack.chandydocument

import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class ProtocolTest {
    @Test fun onlyTheAppsOwnOriginMayTalkToTheApp() {
        assertTrue(Protocol.allowedOrigin("https://chandyhack.com"))
        for (o in listOf("http://chandyhack.com", "https://live.chandyhack.com", "https://chandyhack.com.evil.example", "https://evil.example", "null", "", null))
            assertFalse(o.toString(), Protocol.allowedOrigin(o))
    }

    @Test fun otherSitesNeverLoadInsideTheApp() {
        assertTrue(Protocol.isOwnSite("https://chandyhack.com/?assistant=1"))
        assertTrue(Protocol.isOwnSite("https://CHANDYHACK.com/api/session.php"))
        assertFalse(Protocol.isOwnSite("http://chandyhack.com/"))
        assertFalse(Protocol.isOwnSite("https://vb.chandyhack.com/"))
        assertFalse(Protocol.isOwnSite("https://chandyhack.com:8443/"))
        assertFalse(Protocol.isOwnSite("javascript:alert(1)"))
        assertFalse(Protocol.isOwnSite("https://evil.example/chandyhack.com"))
    }

    @Test fun unknownOrMalformedMessagesAreIgnored() {
        assertNull(Protocol.parse("not json"))
        assertNull(Protocol.parse("{\"type\":\"runShell\"}"))
        assertNull(Protocol.parse("{\"type\":\"readFile\",\"path\":\"/data\"}"))
        assertNull(Protocol.parse(null))
        assertNotNull(Protocol.parse("{\"type\":\"getPayload\",\"id\":\"r1\"}"))
    }

    @Test fun selectedTextIsBoundedAndEmptyIsNothing() {
        assertNull(Protocol.cleanText("   \n "))
        assertNull(Protocol.cleanText(null))
        assertEquals(Protocol.MAX_TEXT, Protocol.cleanText("ក".repeat(Protocol.MAX_TEXT + 500))!!.length)
        assertEquals("abc", Protocol.cleanText(" a\u0000bc "))
    }

    @Test fun payloadCarriesTextAsDataNotMarkup() {
        val p = JSONObject(Protocol.payload("<script>x</script> \"q\"", "/__native/shared/AAAAAAAAAAAAAAAAAAAAAAAA", "Samsung Notes", "process_text", "r7"))
        assertEquals("payload", p.getString("type"))
        assertEquals("r7", p.getString("re"))
        assertEquals("<script>x</script> \"q\"", p.getString("text"))
        assertEquals("process_text", p.getString("kind"))
    }

    @Test fun sharedFileTokensArePathSafe() {
        assertEquals("AAAAAAAAAAAAAAAAAAAAAAAA", Protocol.tokenOf("/__native/shared/AAAAAAAAAAAAAAAAAAAAAAAA"))
        assertNull(Protocol.tokenOf("/__native/shared/../../etc/passwd"))
        assertNull(Protocol.tokenOf("/__native/shared/short"))
        assertNull(Protocol.tokenOf("/api/session.php"))
    }

    @Test fun savedFileNamesCannotEscape() {
        assertEquals("_.._a_b.txt", Protocol.safeName("/../a\\b.txt"))
        assertEquals("ChandyDocument", Protocol.safeName(""))
        assertEquals("ChandyDocument", Protocol.safeName(".."))
    }

    @Test fun versionCodesAlwaysGrow() {
        assertEquals(40000, Protocol.versionCode("4.0.0"))
        assertTrue(Protocol.versionCode("4.0.1") > Protocol.versionCode("4.0.0"))
        assertTrue(Protocol.versionCode("4.1.0") > Protocol.versionCode("4.0.99"))
        assertTrue(Protocol.versionCode("5.0.0") > Protocol.versionCode("4.99.99"))
        assertEquals(BuildConfig.VERSION_CODE, Protocol.versionCode(BuildConfig.VERSION_NAME.removeSuffix("-debug")))
    }

    @Test fun speechRateIsClamped() {
        assertEquals(0.5f, Protocol.rate(0.1))
        assertEquals(2.0f, Protocol.rate(9.0))
        assertEquals(1.15f, Protocol.rate(1.15), 0.0001f)
    }

    @Test fun releaseAndDebugBuildsTalkOnlyToTheRealSite() {
        // only the separate e2e test build (app ID ...e2e) may point elsewhere
        if (BuildConfig.BUILD_TYPE != "e2e") assertEquals("https://chandyhack.com", Protocol.ORIGIN)
    }

    @Test fun sharedLinksKeepTitleAndAddress() {
        assertEquals("Budget law 2027\nhttps://example.org/a", Protocol.sharedText("https://example.org/a", "Budget law 2027"))
        assertEquals("plain text", Protocol.sharedText("plain text", null))
        assertEquals("Title only", Protocol.sharedText(null, "Title only"))
        assertEquals("Title inside text https://x.org", Protocol.sharedText("Title inside text https://x.org", "Title inside text"))
        assertNull(Protocol.sharedText("  ", "  "))
        assertEquals(300, Protocol.sharedText(null, "x".repeat(1000))!!.length)
    }
}
