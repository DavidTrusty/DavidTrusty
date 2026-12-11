package com.chandyhack.khmerlive

import android.animation.ValueAnimator
import android.annotation.SuppressLint
import android.content.ComponentCallbacks
import android.content.Context
import android.content.res.ColorStateList
import android.content.res.Configuration
import android.graphics.PixelFormat
import android.os.Build
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowInsets
import android.view.WindowManager
import android.widget.ImageView
import android.widget.TextView
import com.chandyhack.khmerlive.core.LagStatus
import com.chandyhack.khmerlive.core.Langs
import com.chandyhack.khmerlive.core.LiveLook
import com.chandyhack.khmerlive.core.OverlayGeometry
import kotlin.math.abs

/**
 * Optional floating controller (needs "display over other apps", off by default). A small titanium
 * glass pill: active state, language heard, live waveform of the Khmer voice, optional one-line
 * subtitle; buttons pause/resume, replay last sentence, skip current translation, remember moment,
 * stop, minimise to a dot, hide (translation continues; the notification brings it back).
 * Dragged anywhere, then it snaps to the nearer side edge and never stays in the bottom band where
 * players put their controls (OverlayGeometry). Position is kept as fractions of the screen, so it
 * survives rotation and folding. It draws its own small window only — it does not read the screen.
 */
class Overlay(private val service: Context, private val prefs: Prefs, keepScreenOn: Boolean = false) {
    private val wm = service.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var view: View? = null
    private val params = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE or WindowManager.LayoutParams.FLAG_LAYOUT_NO_LIMITS,
        PixelFormat.TRANSLUCENT,
    ).apply {
        gravity = Gravity.TOP or Gravity.START
        // 3.6.1: Android 15 QPR1+ ends screen sharing when the screen locks. While Live Media runs with the floating
        // controller shown, the screen is kept on (the user can still lock it with the power button).
        if (keepScreenOn) flags = flags or WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
    }

    private val observer: (AppState.Snapshot) -> Unit = { render(it) }
    private val margin get() = (8 * service.resources.displayMetrics.density).toInt()

    private val configCallbacks = object : ComponentCallbacks {
        override fun onConfigurationChanged(newConfig: Configuration) { view?.post { place(fromSaved = true) } }
        @Deprecated("Deprecated in Java") override fun onLowMemory() {}
    }

    @SuppressLint("ClickableViewAccessibility", "InflateParams")
    fun show() {
        if (view != null) return
        val v = LayoutInflater.from(service).inflate(R.layout.overlay, null)
        v.findViewById<WaveformView>(R.id.ovWave).onDark = true
        fun click(id: Int, f: () -> Unit) = v.findViewById<View>(id).setOnClickListener { f() }
        click(R.id.ovPause) { TranslateService.send(service, if (AppState.snapshot.status == Status.PAUSED) TranslateService.ACTION_RESUME else TranslateService.ACTION_PAUSE) }
        click(R.id.ovReplay) { TranslateService.send(service, TranslateService.ACTION_REPLAY) }
        click(R.id.ovSkip) { TranslateService.send(service, TranslateService.ACTION_SKIP) }
        click(R.id.ovCatchUp) { TranslateService.send(service, TranslateService.ACTION_CATCH_UP) }
        click(R.id.ovBookmark) { TranslateService.send(service, TranslateService.ACTION_BOOKMARK) }
        click(R.id.ovStop) { TranslateService.send(service, TranslateService.ACTION_STOP) }
        click(R.id.ovHide) { TranslateService.send(service, TranslateService.ACTION_HIDE_OVERLAY) } // translation continues
        click(R.id.ovMinimise) { setMini(true) }
        // 3.9: with the floating subtitle window on, this button shows / hides that window; otherwise the line in the pill
        click(R.id.ovSubToggle) {
            if (prefs.subWindow) prefs.subVisible = !prefs.subVisible else prefs.overlaySubtitle = !prefs.overlaySubtitle
            render(AppState.snapshot)
        }
        click(R.id.ovDotOnly) { setMini(false) }
        drag(v, v)
        drag(v.findViewById(R.id.ovDotOnly), v)
        try {
            wm.addView(v, params); view = v
            AppState.observe(observer)
            service.registerComponentCallbacks(configCallbacks)
            v.post { place(fromSaved = true) }
        } catch (_: Exception) { view = null }
    }

    /** Drag on [handle] moves [root]; a tap is passed on as a click. */
    @SuppressLint("ClickableViewAccessibility")
    private fun drag(handle: View, root: View) {
        var downX = 0f; var downY = 0f; var startX = 0; var startY = 0; var moved = false
        handle.setOnTouchListener { h, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downX = e.rawX; downY = e.rawY; startX = params.x; startY = params.y; moved = false; false }
                MotionEvent.ACTION_MOVE -> {
                    if (moved || abs(e.rawX - downX) > TOUCH_SLOP || abs(e.rawY - downY) > TOUCH_SLOP) {
                        moved = true
                        params.x = startX + (e.rawX - downX).toInt(); params.y = startY + (e.rawY - downY).toInt()
                        try { wm.updateViewLayout(root, params) } catch (_: Exception) { }
                    }
                    moved
                }
                MotionEvent.ACTION_UP, MotionEvent.ACTION_CANCEL -> {
                    if (moved) { place(fromSaved = false); h.isPressed = false; true } else false
                }
                else -> false
            }
        }
    }

    private fun setMini(mini: Boolean) {
        prefs.overlayMini = mini
        render(AppState.snapshot)
        view?.post { place(fromSaved = false) }
    }

    private data class Screen(val w: Int, val h: Int, val insets: OverlayGeometry.Insets)

    private fun screen(): Screen {
        if (Build.VERSION.SDK_INT >= 30) {
            val m = wm.currentWindowMetrics
            val i = m.windowInsets.getInsetsIgnoringVisibility(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout())
            return Screen(m.bounds.width(), m.bounds.height(), OverlayGeometry.Insets(i.left, i.top, i.right, i.bottom))
        }
        val dm = service.resources.displayMetrics
        val top = (24 * dm.density).toInt(); val bottom = (48 * dm.density).toInt()
        return Screen(dm.widthPixels, dm.heightPixels, OverlayGeometry.Insets(0, top, 0, bottom))
    }

    /** Snap to an edge (outside the bottom band) and remember the place as fractions. */
    private fun place(fromSaved: Boolean) {
        val v = view ?: return
        val s = screen()
        val w = v.width.takeIf { it > 0 } ?: v.measuredWidth
        val h = v.height.takeIf { it > 0 } ?: v.measuredHeight
        val target = if (fromSaved) OverlayGeometry.fromFraction(prefs.overlayFx, prefs.overlayFy, w, h, s.w, s.h, s.insets, margin)
        else OverlayGeometry.snap(params.x, params.y, w, h, s.w, s.h, s.insets, margin)
        val (fx, fy) = OverlayGeometry.toFraction(target, s.w, s.h)
        prefs.overlayFx = fx; prefs.overlayFy = fy
        if (fromSaved || !Prism.animations(service)) { params.x = target.x; params.y = target.y; update(v); return }
        val sx = params.x; val sy = params.y
        ValueAnimator.ofFloat(0f, 1f).apply {
            duration = 180
            addUpdateListener { a -> val f = a.animatedFraction; params.x = (sx + (target.x - sx) * f).toInt(); params.y = (sy + (target.y - sy) * f).toInt(); update(v) }
            start()
        }
    }

    private fun update(v: View) { try { if (view === v) wm.updateViewLayout(v, params) } catch (_: Exception) { } }

    fun refresh() = render(AppState.snapshot)

    private fun render(s: AppState.Snapshot) { bind(view ?: return, s) }

    /** Fill the controller [v] for [s] (also used by the JVM preview renderer, PreviewRenderTest). */
    internal fun bind(v: View, s: AppState.Snapshot) {
        val mini = prefs.overlayMini
        v.findViewById<View>(R.id.ovPill).visibility = if (mini) View.GONE else View.VISIBLE
        v.findViewById<View>(R.id.ovDotOnly).visibility = if (mini) View.VISIBLE else View.GONE
        // 4.1: the state dot in the real state's colour (listening blue→aqua, translating blue→violet, reconnecting amber,
        // waiting violet); paused / call / stopped a plain dim dot, readable on the Midnight glass
        val look = LiveLook.of(s.status.name, speaking = false)
        for (id in intArrayOf(R.id.ovDot, R.id.ovDotState)) v.findViewById<ImageView>(id).apply {
            if (look == LiveLook.Look.PAUSED || look == LiveLook.Look.CALL || look == LiveLook.Look.STOPPED) {
                setImageResource(R.drawable.dot); imageTintList = ColorStateList.valueOf(service.getColor(R.color.overlay_text_dim))
            } else { imageTintList = null; setImageDrawable(Prism.dot(service, look)) }
        }
        val active = s.status == Status.LISTENING || s.status == Status.TRANSLATING
        v.findViewById<TextView>(R.id.ovLang).text = when {
            s.notice.isNotEmpty() -> s.notice
            s.status == Status.PAUSED && s.pauseReason.isNotEmpty() -> s.pauseReason
            active -> if (s.lang.isEmpty() || s.lang == "und") service.getString(R.string.lang_unknown) else Langs.name(s.lang, prefs.uiLang == "km")
            else -> TranslateService.statusText(service, s.status)
        }
        val lagSec = if (active) LagStatus.badgeSeconds(s.lagMs) else 0
        val far = active && LagStatus.offerCatchUp(s.lagMs)
        v.findViewById<TextView>(R.id.ovLag).apply {
            visibility = if (lagSec > 0) View.VISIBLE else View.GONE
            text = service.getString(R.string.lag_badge, lagSec)
            contentDescription = service.getString(R.string.lag_description, lagSec)
            setTextColor(service.getColor(if (far) R.color.overlay_wait else R.color.overlay_text_dim)) // amber only as a warning
        }
        v.findViewById<View>(R.id.ovCatchUp).visibility = if (far) View.VISIBLE else View.GONE
        val paused = s.status == Status.PAUSED
        v.findViewById<ImageView>(R.id.ovPause).apply {
            setImageResource(if (paused) R.drawable.ic_play else R.drawable.ic_pause)
            contentDescription = service.getString(if (paused) R.string.resume else R.string.pause)
        }
        v.findViewById<View>(R.id.ovReplay).apply { isEnabled = !paused && s.lastKhmer.isNotEmpty(); alpha = if (isEnabled) 1f else 0.4f }
        v.findViewById<View>(R.id.ovSkip).apply { isEnabled = !paused; alpha = if (isEnabled) 1f else 0.4f }
        val window = prefs.subWindow
        v.findViewById<ImageView>(R.id.ovSubToggle).alpha = if (if (window) prefs.subVisible else prefs.overlaySubtitle) 1f else 0.45f
        val sub = v.findViewById<TextView>(R.id.ovSubtitle)
        val last = s.lastKhmer
        // the line in the pill is not repeated while the floating subtitle window shows the same text
        sub.visibility = if (!window && prefs.overlaySubtitle && last.isNotEmpty() && !mini) View.VISIBLE else View.GONE
        sub.text = last
    }

    fun remove() {
        val v = view ?: return
        view = null
        AppState.unobserve(observer)
        try { service.unregisterComponentCallbacks(configCallbacks) } catch (_: Exception) { }
        try { wm.removeView(v) } catch (_: Exception) { }
    }

    private companion object { const val TOUCH_SLOP = 10 }
}
