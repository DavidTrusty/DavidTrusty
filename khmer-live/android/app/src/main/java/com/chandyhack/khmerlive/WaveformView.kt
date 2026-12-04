package com.chandyhack.khmerlive

import android.animation.ValueAnimator
import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.util.AttributeSet
import android.view.View
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.sin

/**
 * A small live waveform of the KHMER VOICE (not of the video): bars from the level this app's own
 * player reports (AppState.voiceLevel). The phone's text-to-speech plays from another app, so its
 * level cannot be measured: then a gentle "speaking" pattern is drawn — or still bars when the user
 * asked Android for fewer animations.
 */
class WaveformView @JvmOverloads constructor(ctx: Context, attrs: AttributeSet? = null) : View(ctx, attrs) {
    private val bars = FloatArray(BARS)
    private var head = 0
    private var phase = 0.0
    private val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ctx.getColor(R.color.steel) }
    private val idle = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ctx.getColor(R.color.overlay_text_dim) }
    private val rect = RectF()
    private val animate get() = ValueAnimator.areAnimatorsEnabled()

    private val tick = object : Runnable {
        override fun run() {
            sample(AppState.voiceLevel)
            invalidate()
            postDelayed(this, FRAME_MS)
        }
    }

    override fun onAttachedToWindow() { super.onAttachedToWindow(); post(tick) }
    override fun onDetachedFromWindow() { removeCallbacks(tick); super.onDetachedFromWindow() }

    private fun sample(level: Float) {
        val v = when {
            level < 0f -> if (animate) { phase += 0.55; (0.35 + 0.3 * abs(sin(phase)) + 0.15 * abs(sin(phase * 2.3))).toFloat() } else 0.5f
            level <= 0.0005f -> 0f
            // dB scale: -54 dB → 0, 0 dB → 1
            else -> ((20 * log10(level.toDouble()) + 54) / 54).toFloat().coerceIn(0.05f, 1f)
        }
        bars[head] = v
        head = (head + 1) % BARS
    }

    override fun onDraw(canvas: Canvas) {
        val w = width.toFloat(); val h = height.toFloat()
        val slot = w / BARS
        val bw = slot * 0.55f
        for (i in 0 until BARS) {
            val v = bars[(head + i) % BARS]
            val bh = maxOf(bw, v * h)
            val x = i * slot + (slot - bw) / 2
            rect.set(x, (h - bh) / 2, x + bw, (h + bh) / 2)
            canvas.drawRoundRect(rect, bw / 2, bw / 2, if (v > 0f) paint else idle)
        }
    }

    private companion object { const val BARS = 18; const val FRAME_MS = 60L }
}
