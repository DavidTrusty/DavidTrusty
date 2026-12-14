package com.chandyhack.chandydocument

import android.content.Intent
import android.content.res.Configuration
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.util.TypedValue
import android.view.Gravity
import android.view.ViewOutlineProvider
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.core.net.toUri
import androidx.activity.OnBackPressedCallback
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

/**
 * "Ask Chandy AI": the compact floating assistant. It is an ordinary translucent window of this app placed over the
 * app he is reading in — no "draw over other apps" permission and no accessibility service.
 *
 * The text arrives only through his explicit action (the text-selection menu, or Share). It is kept in memory,
 * handed to the page when the page asks, and sent to the AI only when he taps a question or action there. The
 * window never returns a result, so the text in the other app is never changed. Closing it returns to that app.
 */
class AssistantActivity : WebActivity() {
    companion object {
        /** Internal: opened by CaptureActivity with one screen picture (a token of SharedFiles in this process). */
        const val ACTION_SCREEN = "com.chandyhack.chandydocument.action.SCREEN"
        const val EXTRA_TOKEN = "com.chandyhack.chandydocument.extra.TOKEN"
    }

    private var text: String? = null
    private var image: String? = null
    private var app: String? = null
    private var kind = "share"
    private var mode = "compact"            // compact | expanded | minimised
    private lateinit var card: FrameLayout

    override fun startUrl() = BuildConfig.SITE + "/?assistant=1"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        readIntent(intent)
        card = FrameLayout(this)
        card.setBackgroundResource(R.drawable.card_bg)
        card.outlineProvider = ViewOutlineProvider.BACKGROUND
        card.clipToOutline = true
        card.addView(createWeb())
        setContentView(card)
        // the question box stays above the keyboard
        ViewCompat.setOnApplyWindowInsetsListener(card) { v, insets ->
            val ime = insets.getInsets(WindowInsetsCompat.Type.ime())
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.setPadding(0, if (mode == "expanded") bars.top else 0, 0, if (ime.bottom > 0) maxOf(0, ime.bottom - outsideBottom()) else 0)
            WindowInsetsCompat.CONSUMED
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() { if (mode == "minimised") onWindow("restore") else finish() }
        })
        applyWindow()
        web.loadUrl(startUrl())
    }

    /** A new selection while the window is open: the page shows the new text. */
    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        readIntent(intent)
        send(Protocol.payload(text, image, app, kind))
    }

    override fun onGetPayload(id: String?) { send(Protocol.payload(text, image, app, kind, id)) }

    override fun onClosePage() { finish() }

    override fun onWindow(op: String) {
        mode = when (op) { "expand" -> "expanded"; "minimise" -> "minimised"; else -> "compact" }
        applyWindow()
        ViewCompat.requestApplyInsets(card)
    }

    override fun onConfigurationChanged(newConfig: Configuration) { super.onConfigurationChanged(newConfig); applyWindow() }

    private fun dp(v: Int) = TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v.toFloat(), resources.displayMetrics).toInt()
    private fun outsideBottom() = if (mode == "compact") dp(8) else 0

    /** Size and place the window: a card at the bottom (phones), centred (tablets, DeX), full, or only its title bar. */
    private fun applyWindow() {
        val c = resources.configuration
        val w = c.screenWidthDp; val h = c.screenHeightDp
        val lp = window.attributes
        when (mode) {
            "expanded" -> {
                lp.width = WindowManager.LayoutParams.MATCH_PARENT; lp.height = WindowManager.LayoutParams.MATCH_PARENT
                lp.gravity = Gravity.CENTER; lp.y = 0; lp.dimAmount = 0.35f
                window.clearFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL)
                window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            }
            "minimised" -> {
                // only the title bar, at the bottom; the app behind can be used normally
                lp.width = dp(minOf(w - 16, 560)); lp.height = dp(76)
                lp.gravity = Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL; lp.y = dp(12)
                window.clearFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
                window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL)
            }
            else -> {
                val big = w >= 600 && h >= 500                      // tablets, unfolded Fold, DeX windows
                lp.width = dp(if (big) minOf(620, w - 48) else w - 12)
                lp.height = dp(if (big) minOf(760, (h * 0.86).toInt()) else if (h < 480) h - 12 else (h * 0.74).toInt())
                lp.gravity = if (big) Gravity.CENTER else (Gravity.BOTTOM or Gravity.CENTER_HORIZONTAL)
                lp.y = if (big) 0 else dp(6)
                lp.dimAmount = 0.35f
                window.clearFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL)
                window.addFlags(WindowManager.LayoutParams.FLAG_DIM_BEHIND)
            }
        }
        window.attributes = lp
        card.clipToOutline = mode != "expanded"
    }

    private fun readIntent(i: Intent?) {
        if (i == null) return
        text = null; image = null
        when (i.action) {
            Intent.ACTION_PROCESS_TEXT -> {
                kind = "process_text"
                text = Protocol.cleanText(i.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT))
            }
            Intent.ACTION_SEND -> {
                kind = "share"
                // a shared web page arrives as title + address: keep both
                text = Protocol.sharedText(i.getCharSequenceExtra(Intent.EXTRA_TEXT), i.getCharSequenceExtra(Intent.EXTRA_SUBJECT))
                if (i.type?.startsWith("image/") == true) stream(i)?.let { u -> SharedFiles.fromUri(this, u)?.let { image = Protocol.sharedPath(it) } }
            }
            ACTION_SCREEN -> {
                // only a token this process created a moment ago is accepted; anything else opens an empty assistant
                kind = "screen"
                val t = i.getStringExtra(EXTRA_TOKEN)
                if (SharedFiles.has(t)) image = Protocol.sharedPath(t!!)
            }
        }
        app = callerName()
    }

    /** The name of the app he was reading in (shown as "From another app · Samsung Notes"). */
    private fun callerName(): String? {
        val pkg = (referrer ?: callingActivity?.let { ("android-app://" + it.packageName).toUri() })?.host ?: return null
        if (pkg == packageName) return null
        return try { packageManager.getApplicationLabel(packageManager.getApplicationInfo(pkg, 0)).toString() } catch (_: Exception) { null }
    }

    @Suppress("DEPRECATION")
    private fun stream(i: Intent): Uri? = if (Build.VERSION.SDK_INT >= 33) i.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else i.getParcelableExtra(Intent.EXTRA_STREAM)
}
