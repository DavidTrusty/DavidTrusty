package com.chandyhack.khmerlive

import android.annotation.SuppressLint
import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.Configuration
import android.graphics.Color
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.graphics.text.LineBreaker
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.TypedValue
import android.view.Gravity
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.LinearLayout
import android.widget.TextView
import com.chandyhack.khmerlive.core.SubtitleText
import com.chandyhack.khmerlive.core.SubtitleTimeline
import java.util.Locale
import kotlin.math.abs

/**
 * 3.9 floating subtitles: an optional window with the Khmer line (and, if chosen, the original words above it) over
 * whatever plays — YouTube, TikTok or any app whose sound is being translated. It needs the same "display over other
 * apps" permission as the floating controller and is off until the user turns it on.
 *
 * It draws its own small window only: it never reads the screen, never covers the whole screen and passes every touch
 * outside its text to the app below. Drag it up or down; double-tap switches compact / expanded. Size, background and
 * opacity come from [Prefs]. Text is shaped by Android with the Khmer locale (dictionary line breaking) and balanced lines.
 */
class SubtitleOverlay(private val ctx: Context, private val prefs: Prefs, private val timeline: SubtitleTimeline) {
    private val wm = ctx.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private val main = Handler(Looper.getMainLooper())
    /** the subtitle box itself is the window (wrap content), so no touch outside the text is taken from the app below */
    private var root: LinearLayout? = null
    private lateinit var src: TextView
    private lateinit var km: TextView
    private var lastKey = ""
    private val density get() = ctx.resources.displayMetrics.density

    private val params = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
        PixelFormat.TRANSLUCENT,
    ).apply { gravity = Gravity.TOP or Gravity.CENTER_HORIZONTAL }

    private val tick = object : Runnable {
        override fun run() { render(); main.postDelayed(this, 250) }
    }

    private val configCallbacks = object : ComponentCallbacks {
        override fun onConfigurationChanged(newConfig: Configuration) { main.post { place() } }
        @Deprecated("Deprecated in Java") override fun onLowMemory() {}
    }

    val showing: Boolean get() = root != null

    @SuppressLint("ClickableViewAccessibility")
    fun show() {
        if (root != null) return
        fun text(): TextView = TextView(ctx).apply {
            gravity = Gravity.CENTER_HORIZONTAL
            textLocale = Locale.forLanguageTag("km-KH")
            if (Build.VERSION.SDK_INT >= 29) breakStrategy = LineBreaker.BREAK_STRATEGY_BALANCED
            setLineSpacing(0f, 1.25f) // Khmer stacked consonants and vowels need room above and below
            includeFontPadding = true
            setShadowLayer(4f, 0f, 1f, Color.argb(160, 0, 0, 0))
        }
        src = text().apply { alpha = 0.8f; visibility = View.GONE; textLocale = Locale.getDefault() }
        km = text()
        val box = LinearLayout(ctx).apply {
            orientation = LinearLayout.VERTICAL
            gravity = Gravity.CENTER_HORIZONTAL
            val pad = (12 * density).toInt()
            setPadding(pad, (6 * density).toInt(), pad, (8 * density).toInt())
            addView(src); addView(km)
            importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_YES
            accessibilityLiveRegion = View.ACCESSIBILITY_LIVE_REGION_POLITE
            visibility = View.GONE
        }
        drag(box)
        try {
            wm.addView(box, params); root = box
            ctx.registerComponentCallbacks(configCallbacks)
            style(); place(); main.post(tick)
        } catch (_: Exception) { root = null }
    }

    /** Vertical drag moves the subtitle; a double tap switches compact / expanded. Taps elsewhere reach the app below. */
    @SuppressLint("ClickableViewAccessibility")
    private fun drag(v: View) {
        var downY = 0f; var startY = 0; var moved = false; var lastTap = 0L
        v.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downY = e.rawY; startY = params.y; moved = false; true }
                MotionEvent.ACTION_MOVE -> {
                    if (moved || abs(e.rawY - downY) > 10) { moved = true; params.y = startY + (e.rawY - downY).toInt(); update() }
                    true
                }
                MotionEvent.ACTION_UP -> {
                    if (moved) { val h = screenHeight(); if (h > 0) prefs.subFy = (params.y.toFloat() / h).coerceIn(0.04f, 0.9f); place() }
                    else {
                        val now = System.currentTimeMillis()
                        if (now - lastTap < 350) { prefs.subLayout = if (prefs.subLayout == "expanded") "compact" else "expanded"; lastKey = ""; render() }
                        lastTap = now
                    }
                    true
                }
                else -> true
            }
        }
    }

    private fun screenHeight(): Int =
        if (Build.VERSION.SDK_INT >= 30) wm.currentWindowMetrics.bounds.height() else ctx.resources.displayMetrics.heightPixels

    private fun screenWidth(): Int =
        if (Build.VERSION.SDK_INT >= 30) wm.currentWindowMetrics.bounds.width() else ctx.resources.displayMetrics.widthPixels

    private fun place() {
        val h = screenHeight()
        // at most the screen width less a margin, and never wider than ~640 dp (long lines are hard to read)
        val w = minOf(screenWidth() - (48 * density).toInt(), (640 * density).toInt())
        km.maxWidth = w; src.maxWidth = w
        params.y = (prefs.subFy.coerceIn(0.04f, 0.9f) * h).toInt()
        update()
    }

    private fun update() { val r = root ?: return; try { wm.updateViewLayout(r, params) } catch (_: Exception) { } }

    /** Settings changed (size, background, opacity, dual line): apply at once. */
    fun refresh() { style(); lastKey = ""; render() }

    private fun style() {
        val box = root ?: return
        val alpha = (prefs.subOpacity * 255 / 100).coerceIn(0, 255)
        val (bg, fg) = when (prefs.subBg) {
            "light" -> Color.argb(alpha, 246, 247, 249) to Color.rgb(17, 17, 17)
            "none" -> Color.TRANSPARENT to Color.WHITE
            else -> Color.argb(alpha, 15, 17, 19) to Color.rgb(245, 245, 245)
        }
        box.background = GradientDrawable().apply { setColor(bg); cornerRadius = 14 * density }
        val sp = SubtitleText.sizeSp(prefs.subSize)
        km.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp); km.setTextColor(fg)
        src.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp * 0.72f); src.setTextColor(fg)
        // the text outline helps only on a transparent background; on a solid one it blurs the Khmer signs
        val shadow = if (prefs.subBg == "none") Color.argb(200, 0, 0, 0) else Color.TRANSPARENT
        km.setShadowLayer(4f, 0f, 1f, shadow); src.setShadowLayer(4f, 0f, 1f, shadow)
    }

    private fun render() {
        val box = root ?: return
        val cue = if (prefs.subVisible) timeline.current() else null
        if (cue == null) { if (box.visibility != View.GONE) box.visibility = View.GONE; lastKey = ""; return }
        val expanded = prefs.subLayout == "expanded"
        val key = "${cue.id}|${cue.khmer.length}|$expanded|${prefs.subDual}"
        if (key == lastKey && box.visibility == View.VISIBLE) return
        lastKey = key
        val max = SubtitleText.maxChars(prefs.subSize, expanded)
        km.maxLines = if (expanded) 4 else 2
        km.text = SubtitleText.tail(cue.khmer, max)
        val dual = prefs.subDual && cue.source.isNotBlank()
        src.visibility = if (dual) View.VISIBLE else View.GONE
        if (dual) { src.maxLines = if (expanded) 3 else 1; src.text = SubtitleText.tail(cue.source, max) }
        box.contentDescription = cue.khmer
        box.visibility = View.VISIBLE
    }

    fun remove() {
        val r = root ?: return
        root = null
        main.removeCallbacks(tick)
        try { ctx.unregisterComponentCallbacks(configCallbacks) } catch (_: Exception) { }
        try { wm.removeView(r) } catch (_: Exception) { }
    }
}
