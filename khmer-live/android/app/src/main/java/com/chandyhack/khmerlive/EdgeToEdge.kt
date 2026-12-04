package com.chandyhack.khmerlive

import android.app.Activity
import android.content.res.Configuration
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController

/**
 * Edge-to-edge (enforced by Android 15+ for apps targeting API 35+): the window draws behind the
 * status and navigation bars and every screen pads its root view with the system-bar, cut-out and
 * keyboard insets. Bar icons follow the Glacier (light) / Titanium (dark) variant.
 */
object EdgeToEdge {
    fun apply(activity: Activity, root: View, padTop: Boolean = true) {
        val w = activity.window
        if (Build.VERSION.SDK_INT >= 30) w.setDecorFitsSystemWindows(false)
        else @Suppress("DEPRECATION") run {
            w.decorView.systemUiVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE or View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN or View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
        }
        bars(activity)
        val base = intArrayOf(root.paddingLeft, root.paddingTop, root.paddingRight, root.paddingBottom)
        root.setOnApplyWindowInsetsListener { v, insets ->
            val (l, t, r, b) = if (Build.VERSION.SDK_INT >= 30) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                listOf(i.left, i.top, i.right, i.bottom)
            } else @Suppress("DEPRECATION") listOf(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            v.setPadding(base[0] + l, base[1] + if (padTop) t else 0, base[2] + r, base[3] + b)
            insets
        }
        root.requestApplyInsets()
    }

    fun isNight(activity: Activity): Boolean =
        (activity.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES

    /** Dark bar icons on Glacier, light icons on Titanium. */
    fun bars(activity: Activity) {
        val light = !isNight(activity)
        if (Build.VERSION.SDK_INT >= 30) {
            val mask = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS or WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS
            activity.window.insetsController?.setSystemBarsAppearance(if (light) mask else 0, mask)
        } else @Suppress("DEPRECATION") run {
            val v = activity.window.decorView
            var f = v.systemUiVisibility
            f = if (light) f or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
            else f and (View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR).inv()
            v.systemUiVisibility = f
        }
    }
}
