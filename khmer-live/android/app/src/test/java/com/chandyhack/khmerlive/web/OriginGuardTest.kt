package com.chandyhack.khmerlive.web

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class OriginGuardTest {
    private val base = "https://translate.chandyhack.com/"

    @Test fun sameOriginIncludesPathsQueriesAndDefaultPort() {
        assertTrue(OriginGuard.sameOrigin("https://translate.chandyhack.com/#/meeting", base))
        assertTrue(OriginGuard.sameOrigin("https://TRANSLATE.chandyhack.com:443/docs?x=1", base))
    }

    @Test fun otherOriginsAreRejected() {
        for (u in listOf(
            "https://chandyhack.com/", "https://evil.translate.chandyhack.com/", "http://translate.chandyhack.com/",
            "https://translate.chandyhack.com:8443/", "https://translate.chandyhack.com.evil.com/",
            "https://translate.chandyhack.com@evil.com/", "file:///android_asset/x.html", "javascript:alert(1)",
            "data:text/html,hi", "about:blank", "", null,
        )) assertFalse("$u", OriginGuard.sameOrigin(u, base))
    }

    @Test fun userInfoIsNeverTrusted() = assertNull(OriginGuard.origin("https://translate.chandyhack.com@evil.com/"))

    @Test fun normalisesTypedAddresses() {
        assertEquals("https://translate.chandyhack.com/", OriginGuard.normaliseBase(" https://translate.chandyhack.com "))
        assertEquals("https://example.org/khmerlive/", OriginGuard.normaliseBase("https://example.org/khmerlive/"))
        assertEquals("http://127.0.0.1:8080/", OriginGuard.normaliseBase("http://127.0.0.1:8080"))
        assertNull(OriginGuard.normaliseBase("http://translate.chandyhack.com/"))
        assertNull(OriginGuard.normaliseBase("ftp://x/"))
        assertNull(OriginGuard.normaliseBase("https://a@b.com/"))
        assertNull(OriginGuard.normaliseBase("not a url"))
    }

    @Test fun apiBaseForTheMediaService() {
        assertEquals("https://translate.chandyhack.com", OriginGuard.apiBase("https://translate.chandyhack.com/"))
        assertEquals("https://translate.chandyhack.com", OriginGuard.apiBase("https://translate.chandyhack.com/api/"))
        assertEquals("https://example.org/khmerlive", OriginGuard.apiBase("https://example.org/khmerlive/api"))
        assertNull(OriginGuard.apiBase("http://example.org/"))
    }

    @Test fun externalSchemes() {
        assertTrue(OriginGuard.externalAllowed("https://youtube.com/"))
        assertTrue(OriginGuard.externalAllowed("mailto:a@example.com"))
        assertFalse(OriginGuard.externalAllowed("intent://x#Intent;end"))
        assertFalse(OriginGuard.externalAllowed("file:///sdcard/x"))
        assertFalse(OriginGuard.externalAllowed("javascript:alert(1)"))
    }
}
