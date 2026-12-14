package com.chandyhack.chandydocument

import android.app.StatusBarManager
import android.content.ComponentName
import android.content.Intent
import android.graphics.drawable.Icon
import androidx.core.content.edit
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.widget.FrameLayout
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * The full ChandyDocument website in the app. Everything (sign-in, library, encryption, sync, AI) is the website
 * itself, so it updates by itself when the website is updated — no new APK is needed for website changes.
 */
class MainActivity : WebActivity() {
    private var sharedTokens: List<String> = emptyList()

    override fun startUrl(): String {
        val base = BuildConfig.SITE + "/"
        return if (sharedTokens.isNotEmpty()) base + "?nativeShared=" + sharedTokens.joinToString(",") else base
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val root = FrameLayout(this)
        root.addView(createWeb())
        setContentView(root)
        // the page never sits under the status bar, the navigation bar or the keyboard
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val b = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.ime() or WindowInsetsCompat.Type.displayCutout())
            v.setPadding(b.left, b.top, b.right, b.bottom); WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { if (web.canGoBack()) web.goBack() else { isEnabled = false; onBackPressedDispatcher.onBackPressed() } }
        })
        offerTileOnce()
        val url = readIntent(intent)
        if (savedInstanceState == null || web.restoreState(savedInstanceState) == null) web.loadUrl(url ?: startUrl())
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        readIntent(intent)?.let { web.loadUrl(it) }
    }

    /**
     * Android 13+: once, a few seconds after the app opens, Android's own dialog asks whether to add the "Chandy AI"
     * tile to Quick Settings (the screen fallback for apps without "Ask Chandy AI"). One tap; never asked again.
     * Older Android: the tile is added by hand (pencil in Quick Settings), see the install guide.
     */
    private fun offerTileOnce() {
        if (Build.VERSION.SDK_INT < 33) return
        val prefs = getSharedPreferences("chandy", MODE_PRIVATE)
        if (prefs.getBoolean("tileOffered", false)) return
        web.postDelayed({
            if (isFinishing || prefs.getBoolean("tileOffered", false)) return@postDelayed
            prefs.edit { putBoolean("tileOffered", true) }
            try {
                getSystemService(StatusBarManager::class.java).requestAddTileService(
                    ComponentName(this, ChandyTileService::class.java), getString(R.string.tile_label),
                    Icon.createWithResource(this, R.drawable.ic_tile), mainExecutor) { }
            } catch (_: Exception) { /* not offered on this device: the guide explains the manual way */ }
        }, 4000)
    }

    override fun onSaveInstanceState(outState: Bundle) { super.onSaveInstanceState(outState); web.saveState(outState) }

    /** Documents shared to the app, or a link to the site. Returns the address to open, or null. */
    private fun readIntent(i: Intent?): String? {
        if (i == null) return null
        when (i.action) {
            Intent.ACTION_VIEW -> {
                val d = i.data ?: return null
                // "Open with ChandyDocument" (v4.0.1): a PDF/Word file from another app. Only content:// is accepted;
                // it goes through the same size-limited, in-memory path as Share, then into the library.
                if (d.scheme == "content") {
                    sharedTokens = listOfNotNull(SharedFiles.fromUri(this, d))
                    if (sharedTokens.isEmpty()) { toast(R.string.too_large); return null }
                    return startUrl()
                }
                return d.toString().takeIf { Protocol.isOwnSite(it) }
            }
            Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE -> {
                val uris = mutableListOf<Uri>()
                if (i.action == Intent.ACTION_SEND) stream(i)?.let { uris.add(it) } else streams(i)?.let { uris.addAll(it) }
                sharedTokens = uris.take(10).mapNotNull { SharedFiles.fromUri(this, it) }
                if (sharedTokens.isEmpty()) { if (uris.isNotEmpty()) toast(R.string.too_large); return null }
                return startUrl()
            }
        }
        return null
    }
    @Suppress("DEPRECATION")
    private fun stream(i: Intent): Uri? = if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra(Intent.EXTRA_STREAM)
    @Suppress("DEPRECATION")
    private fun streams(i: Intent): List<Uri>? = if (Build.VERSION.SDK_INT >= 33) i.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableArrayListExtra(Intent.EXTRA_STREAM)
}
