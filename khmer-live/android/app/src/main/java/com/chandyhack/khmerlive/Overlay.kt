package com.chandyhack.khmerlive

import android.annotation.SuppressLint
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.PixelFormat
import android.view.Gravity
import android.view.LayoutInflater
import android.view.MotionEvent
import android.view.View
import android.view.WindowManager
import android.widget.ImageView
import android.widget.TextView
import com.chandyhack.khmerlive.core.Langs
import kotlin.math.abs

/**
 * Optional floating controller (needs the "display over other apps" permission, off by default):
 * a small pill that can be dragged anywhere, showing whether the translation is active, the
 * language heard, pause/resume and stop, and optionally one line of Khmer subtitle. Hiding it does
 * not stop the translation. It draws its own small window only — it does not read the screen.
 */
class Overlay(private val service: Context, private val prefs: Prefs) {
    private val wm = service.getSystemService(Context.WINDOW_SERVICE) as WindowManager
    private var view: View? = null
    private val params = WindowManager.LayoutParams(
        WindowManager.LayoutParams.WRAP_CONTENT, WindowManager.LayoutParams.WRAP_CONTENT,
        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
        PixelFormat.TRANSLUCENT,
    ).apply { gravity = Gravity.TOP or Gravity.START; x = 24; y = 240 }

    private val observer: (AppState.Snapshot) -> Unit = { render(it) }

    @SuppressLint("ClickableViewAccessibility", "InflateParams")
    fun show() {
        if (view != null) return
        val v = LayoutInflater.from(service).inflate(R.layout.overlay, null)
        v.findViewById<View>(R.id.ovPause).setOnClickListener {
            TranslateService.send(service, if (AppState.snapshot.status == Status.PAUSED) TranslateService.ACTION_RESUME else TranslateService.ACTION_PAUSE)
        }
        v.findViewById<View>(R.id.ovStop).setOnClickListener { TranslateService.send(service, TranslateService.ACTION_STOP) }
        v.findViewById<View>(R.id.ovHide).setOnClickListener { remove() } // translation continues
        var downX = 0f; var downY = 0f; var startX = 0; var startY = 0
        v.setOnTouchListener { _, e ->
            when (e.actionMasked) {
                MotionEvent.ACTION_DOWN -> { downX = e.rawX; downY = e.rawY; startX = params.x; startY = params.y; true }
                MotionEvent.ACTION_MOVE -> {
                    if (abs(e.rawX - downX) > 6 || abs(e.rawY - downY) > 6) {
                        params.x = startX + (e.rawX - downX).toInt(); params.y = startY + (e.rawY - downY).toInt()
                        try { wm.updateViewLayout(v, params) } catch (_: Exception) { }
                    }
                    true
                }
                else -> false
            }
        }
        try { wm.addView(v, params); view = v; AppState.observe(observer) } catch (_: Exception) { view = null }
    }

    fun refresh() = render(AppState.snapshot)

    private fun render(s: AppState.Snapshot) {
        val v = view ?: return
        val color = service.getColor(when (s.status) {
            Status.LISTENING, Status.TRANSLATING -> R.color.emerald
            Status.PAUSED, Status.CALL -> R.color.muted
            else -> R.color.amber
        })
        v.findViewById<ImageView>(R.id.ovDot).imageTintList = ColorStateList.valueOf(color)
        v.findViewById<TextView>(R.id.ovLang).text =
            if (s.status == Status.LISTENING || s.status == Status.TRANSLATING) (if (s.lang.isEmpty() || s.lang == "und") "…" else Langs.name(s.lang, prefs.uiLang == "km"))
            else TranslateService.statusText(service, s.status)
        v.findViewById<TextView>(R.id.ovPause).apply {
            text = if (s.status == Status.PAUSED) "▶" else "⏸"
            contentDescription = service.getString(if (s.status == Status.PAUSED) R.string.resume else R.string.pause)
        }
        val sub = v.findViewById<TextView>(R.id.ovSubtitle)
        val last = s.lines.lastOrNull { it.khmer != null }?.khmer
        sub.visibility = if (prefs.overlaySubtitle && !last.isNullOrEmpty()) View.VISIBLE else View.GONE
        sub.text = last ?: ""
    }

    fun remove() {
        val v = view ?: return
        view = null
        AppState.unobserve(observer)
        try { wm.removeView(v) } catch (_: Exception) { }
    }
}
