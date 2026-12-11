package com.chandyhack.khmerlive

import android.content.Context
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.util.AttributeSet
import android.view.View
import com.chandyhack.khmerlive.core.WaveModel

/**
 * A small waveform of the KHMER VOICE (not of the video), 4.1 Prism look. Driven only by the level this app's own
 * player reports (AppState.voiceLevel), through [WaveModel]:
 *  - voice sounding → gradient bars (aqua → cyan, "speaking");
 *  - silence while a session runs → a calm flat line (blue → aqua, "listening");
 *  - level unknown (-1: the phone's own voice plays from another app, its level cannot be measured) → three still
 *    dots, clearly not a waveform — never a made-up "speaking" pattern;
 *  - no session → a faint flat line.
 * It reads the level only while a session runs, and redraws only when [WaveModel.push] says something visible changed
 * (new level data or the short decay to the flat line): no continuous invalidate() when idle or silent.
 */
class WaveformView @JvmOverloads constructor(ctx: Context, attrs: AttributeSet? = null) : View(ctx, attrs) {
    private val model = WaveModel(BARS)
    /** true on the Midnight floating controller (light marks), false on the light/dark glass of the Live media screen */
    var onDark: Boolean = false
        set(v) { field = v; shaders(); invalidate() }

    private val bar = Paint(Paint.ANTI_ALIAS_FLAG)
    private val line = Paint(Paint.ANTI_ALIAS_FLAG)
    private val mark = Paint(Paint.ANTI_ALIAS_FLAG)
    private var listenShader: Shader? = null
    private val rect = RectF()
    private var running = AppState.snapshot.running

    /** whether the level is being read now (only while a session runs and the view is attached) — for tests */
    internal var ticking = false
        private set

    private val tick = object : Runnable {
        override fun run() {
            if (!running) { ticking = false; if (model.reset()) invalidate(); return }
            if (model.push(AppState.voiceLevel)) invalidate()
            postDelayed(this, FRAME_MS)
        }
    }

    private val observer: (AppState.Snapshot) -> Unit = { s ->
        val was = running
        running = s.running
        if (running && !ticking && isAttachedToWindow) startTicking()
        if (was != running) invalidate() // flat line colour: listening vs stopped
    }

    private fun startTicking() { ticking = true; removeCallbacks(tick); post(tick) }

    override fun onAttachedToWindow() {
        super.onAttachedToWindow()
        running = AppState.snapshot.running
        AppState.observe(observer)
        if (running) startTicking()
    }

    override fun onDetachedFromWindow() {
        AppState.unobserve(observer)
        removeCallbacks(tick); ticking = false
        super.onDetachedFromWindow()
    }

    override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) { super.onSizeChanged(w, h, oldw, oldh); shaders() }

    private fun shaders() {
        val w = width.toFloat().coerceAtLeast(1f)
        val c = context
        bar.shader = LinearGradient(0f, 0f, w, 0f, c.getColor(R.color.st_aqua), c.getColor(R.color.st_cyan), Shader.TileMode.CLAMP)
        listenShader = LinearGradient(0f, 0f, w, 0f, c.getColor(R.color.st_blue), c.getColor(R.color.st_aqua), Shader.TileMode.CLAMP)
        mark.color = c.getColor(if (onDark) R.color.overlay_text_dim else R.color.text2)
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat(); val h = height.toFloat()
        if (w <= 0f || h <= 0f) return
        val slot = w / BARS
        val bw = slot * 0.55f
        if (model.unknown) {
            // "speaking, level not measurable": three still dots in the middle
            val r = bw * 0.6f
            for (k in -1..1) canvas.drawCircle(w / 2 + k * slot * 1.6f, h / 2, r, mark)
            return
        }
        if (model.flat) {
            val c = context
            line.shader = if (running) listenShader else null
            line.color = if (running) 0xFFFFFFFF.toInt() else c.getColor(R.color.faint)
            line.alpha = if (running) 170 else 120
            val th = maxOf(2f, bw * 0.5f)
            rect.set(slot * 0.25f, (h - th) / 2, w - slot * 0.25f, (h + th) / 2)
            canvas.drawRoundRect(rect, th / 2, th / 2, line)
            return
        }
        for (i in 0 until BARS) {
            val v = model.bar(i)
            val bh = maxOf(bw * 0.6f, v * h)
            val x = i * slot + (slot - bw) / 2
            rect.set(x, (h - bh) / 2, x + bw, (h + bh) / 2)
            canvas.drawRoundRect(rect, bw / 2, bw / 2, bar)
        }
    }

    private companion object { const val BARS = 18; const val FRAME_MS = 60L }
}
