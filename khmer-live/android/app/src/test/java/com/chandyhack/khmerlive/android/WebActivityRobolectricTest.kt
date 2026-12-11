package com.chandyhack.khmerlive.android

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.view.ViewGroup
import android.webkit.WebResourceRequest
import android.webkit.WebView
import com.chandyhack.khmerlive.Prefs
import com.chandyhack.khmerlive.R
import com.chandyhack.khmerlive.web.NativeBridge
import com.chandyhack.khmerlive.web.WebActivity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

/** Robolectric: the web shell loads the configured address, exposes the bridge, sends other origins to the browser. */
@RunWith(RobolectricTestRunner::class)
class WebActivityRobolectricTest {
    @Before fun setUp() {
        val ctx: Context = RuntimeEnvironment.getApplication()
        ctx.getSharedPreferences("settings", Context.MODE_PRIVATE).edit().clear().commit()
        Prefs(ctx).lastUpdateCheck = System.currentTimeMillis() // no update request to the real server from a test
    }

    private fun webView(a: WebActivity): WebView = a.findViewById<ViewGroup>(R.id.webHolder).getChildAt(0) as WebView

    private fun request(url: String) = object : WebResourceRequest {
        override fun getUrl(): Uri = Uri.parse(url)
        override fun isForMainFrame() = true
        override fun isRedirect() = false
        override fun hasGesture() = true
        override fun getMethod() = "GET"
        override fun getRequestHeaders(): Map<String, String> = emptyMap()
    }

    @Test fun loadsTheWebAppWithTheBridge() {
        val a = Robolectric.buildActivity(WebActivity::class.java).setup().get()
        val w = webView(a)
        assertEquals("https://live.chandyhack.com/", shadowOf(w).lastLoadedUrl)
        assertNotNull(shadowOf(w).getJavascriptInterface(NativeBridge.NAME))
        assertTrue(w.settings.javaScriptEnabled); assertTrue(w.settings.domStorageEnabled)
        assertFalse(w.settings.allowFileAccess); assertFalse(w.settings.allowContentAccess)
    }

    @Test fun otherOriginsOpenInTheBrowser() {
        val a = Robolectric.buildActivity(WebActivity::class.java).setup().get()
        val w = webView(a)
        val client = shadowOf(w).webViewClient
        assertFalse(client.shouldOverrideUrlLoading(w, request("https://live.chandyhack.com/#/docs")))
        assertTrue(client.shouldOverrideUrlLoading(w, request("https://www.youtube.com/watch?v=x")))
        val started = shadowOf(a).nextStartedActivity
        assertEquals(Intent.ACTION_VIEW, started.action)
        assertEquals("https://www.youtube.com/watch?v=x", started.dataString)
        // a scheme that could start another app's internals is not opened at all
        assertTrue(client.shouldOverrideUrlLoading(w, request("intent://x#Intent;component=a/b;end")))
        assertEquals(null, shadowOf(a).nextStartedActivity)
    }

    @Test fun offlinePageInKhmer() {
        val a = Robolectric.buildActivity(WebActivity::class.java).setup().get()
        val w = webView(a)
        shadowOf(w).webViewClient.onReceivedError(w, request("https://live.chandyhack.com/"), null)
        assertEquals(android.view.View.VISIBLE, a.findViewById<android.view.View>(R.id.offline).visibility)
        a.findViewById<android.view.View>(R.id.retryButton).performClick()
        assertEquals(android.view.View.GONE, a.findViewById<android.view.View>(R.id.offline).visibility)
    }
}
