package com.chandyhack.khmerlive

import android.content.Context
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.provider.Settings
import android.animation.ValueAnimator
import android.view.View
import com.chandyhack.khmerlive.core.LiveLook.Conn
import com.chandyhack.khmerlive.core.LiveLook.Look
import com.chandyhack.khmerlive.core.Motion

/**
 * 4.1 Prism Liquid Glass painting helpers for the native screens: state colours for the chip, dots and the connection
 * line, and the one small fade the screens use. Visual only: nothing here reads or changes the session.
 */
object Prism {
    /** gradient pair of a state: listening blue→aqua, translating blue→violet, speaking aqua→cyan, reconnecting amber,
     *  waiting calm violet, paused/stopped grey */
    fun colors(ctx: Context, look: Look): IntArray {
        fun c(id: Int) = ctx.getColor(id)
        return when (look) {
            Look.LISTENING -> intArrayOf(c(R.color.st_blue), c(R.color.st_aqua))
            Look.TRANSLATING -> intArrayOf(c(R.color.st_blue), c(R.color.st_violet))
            Look.SPEAKING -> intArrayOf(c(R.color.st_aqua), c(R.color.st_cyan))
            Look.STARTING -> intArrayOf(c(R.color.st_blue), c(R.color.st_blue))
            Look.RECONNECTING, Look.OFFLINE -> intArrayOf(c(R.color.st_amber), c(R.color.st_amber))
            Look.WAITING -> intArrayOf(c(R.color.st_violet), c(R.color.st_violet))
            Look.PAUSED, Look.CALL, Look.STOPPED -> intArrayOf(c(R.color.faint), c(R.color.faint))
        }
    }

    fun connLook(conn: Conn): Look = when (conn) {
        Conn.NONE -> Look.STOPPED
        Conn.CONNECTING -> Look.STARTING
        Conn.ONLINE -> Look.LISTENING
        Conn.RECONNECTING, Conn.UNREACHABLE, Conn.SERVICE -> Look.RECONNECTING
        Conn.OFFLINE -> Look.OFFLINE
        Conn.WAITING -> Look.WAITING
    }

    /** a round state dot with the state's gradient */
    fun dot(ctx: Context, look: Look): GradientDrawable = GradientDrawable(GradientDrawable.Orientation.TL_BR, colors(ctx, look)).apply {
        shape = GradientDrawable.OVAL
    }

    /** the chip behind the state text: the state colour as a soft tint (≈10–14 %) with a hairline edge, fully rounded */
    fun chip(ctx: Context, look: Look): GradientDrawable {
        val base = colors(ctx, look)[0]
        val tint = when (look) { Look.RECONNECTING, Look.OFFLINE -> 0x1A; Look.WAITING -> 0x1A; else -> 0x24 }
        return GradientDrawable().apply {
            cornerRadius = 200 * ctx.resources.displayMetrics.density
            setColor(withAlpha(base, tint))
            setStroke((1 * ctx.resources.displayMetrics.density).toInt().coerceAtLeast(1), withAlpha(base, 0x52))
        }
    }

    /** text colour on the chip: amber text for reconnecting / no internet, otherwise the normal text colour (AA) */
    fun chipText(ctx: Context, look: Look): Int =
        ctx.getColor(if (look == Look.RECONNECTING || look == Look.OFFLINE) R.color.reconnect_text else R.color.text)

    fun withAlpha(color: Int, alpha: Int) = Color.argb(alpha, Color.red(color), Color.green(color), Color.blue(color))

    /** Android's "Remove animations" (animator duration scale 0) turns every animation off */
    fun animations(ctx: Context): Boolean {
        val scale = try { Settings.Global.getFloat(ctx.contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) } catch (_: Exception) { 1f }
        return Motion.enabledFor(scale) && ValueAnimator.areAnimatorsEnabled()
    }

    /**
     * The text has ALREADY been set and is visible; only its alpha rises from [Motion.FADE_FROM] to 1 in [Motion.FADE_MS]
     * (≤ 150 ms). Nothing waits for it, so it never delays a subtitle. No animation when animations are off.
     */
    fun fadeIn(v: View) {
        v.animate().cancel()
        if (!animations(v.context)) { v.alpha = 1f; return }
        v.alpha = Motion.FADE_FROM
        v.animate().alpha(1f).setDuration(Motion.FADE_MS).start()
    }
}
