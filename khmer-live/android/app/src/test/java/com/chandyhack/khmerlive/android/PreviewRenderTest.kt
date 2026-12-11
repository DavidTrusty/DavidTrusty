package com.chandyhack.khmerlive.android

import android.app.Application
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Shader
import android.os.Looper
import android.view.ContextThemeWrapper
import android.view.LayoutInflater
import android.view.View
import android.widget.Button
import android.widget.FrameLayout
import android.widget.ProgressBar
import android.widget.TextView
import com.chandyhack.khmerlive.AdvancedActivity
import com.chandyhack.khmerlive.AppState
import com.chandyhack.khmerlive.Line
import com.chandyhack.khmerlive.MediaActivity
import com.chandyhack.khmerlive.Overlay
import com.chandyhack.khmerlive.Prefs
import com.chandyhack.khmerlive.R
import com.chandyhack.khmerlive.Status
import com.chandyhack.khmerlive.SubtitleOverlay
import com.chandyhack.khmerlive.core.LiveMetrics
import com.chandyhack.khmerlive.core.SubtitleTimeline
import org.junit.After
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import java.io.File
import java.util.concurrent.TimeUnit

/**
 * 4.1 previews of the native screens, RENDERED BY ROBOLECTRIC ON THE JVM (native graphics), not phone screenshots.
 * The real layouts and views are inflated at a phone size (412 × 915 dp, xhdpi → 824 × 1830 px) with sample state
 * and drawn into a Bitmap. Runs only with KL_RENDER_PREVIEWS=1 or -PrenderPreviews (build.gradle.kts sets the
 * kl.renderPreviews system property); otherwise every test is skipped and nothing is written.
 *   ./gradlew testDebugUnitTest --tests '*PreviewRenderTest*' -PrenderPreviews
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w412dp-h915dp-port-xhdpi")
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class PreviewRenderTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val out: File get() = File(System.getProperty("kl.previewDir") ?: "build/previews").apply { mkdirs() }
    private val khmer = "សួស្តី តើអ្នកសុខសប្បាយជាទេ?"
    private val english = "Hello, how are you?"

    @Before fun onlyWhenAsked() {
        assumeTrue("set KL_RENDER_PREVIEWS=1 or -PrenderPreviews to render the previews", System.getProperty("kl.renderPreviews") == "1")
        app.getSharedPreferences("settings", Context.MODE_PRIVATE).edit().clear().commit()
    }

    @After fun reset() { AppState.voiceLevel = 0f; AppState.sessionEnded(); idle() }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()

    private fun listening() {
        AppState.sessionEnded(); idle()
        LiveMetrics.startedAt = System.currentTimeMillis() - (12 * 60 + 34) * 1000L // 12:34 into the session (sample)
        AppState.update {
            AppState.Snapshot(status = Status.LISTENING, lang = "en", source = "media", voiceEngine = "azure", voiceKnown = true,
                lines = listOf(Line(1, english, khmer)))
        }
        idle()
    }

    private fun save(v: View, name: String, wPx: Int, hPx: Int? = null, backdrop: Boolean = false) {
        val wSpec = View.MeasureSpec.makeMeasureSpec(wPx, View.MeasureSpec.EXACTLY)
        val hSpec = if (hPx != null) View.MeasureSpec.makeMeasureSpec(hPx, View.MeasureSpec.EXACTLY) else View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED)
        v.measure(wSpec, hSpec)
        v.layout(0, 0, v.measuredWidth, v.measuredHeight)
        val bmp = Bitmap.createBitmap(v.measuredWidth, v.measuredHeight, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        if (backdrop) {
            // a plain stand-in for a video frame behind the floating windows (not a real video)
            c.drawRect(0f, 0f, bmp.width.toFloat(), bmp.height.toFloat(), Paint().apply {
                shader = LinearGradient(0f, 0f, bmp.width.toFloat(), bmp.height.toFloat(), 0xFF6B8FB5.toInt(), 0xFF2C3E50.toInt(), Shader.TileMode.CLAMP)
            })
        }
        v.draw(c)
        File(out, "android-$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    private val phoneW get() = (412 * app.resources.displayMetrics.density).toInt()
    private val phoneH get() = (915 * app.resources.displayMetrics.density).toInt()

    private fun media(name: String) {
        listening()
        val a = Robolectric.buildActivity(MediaActivity::class.java).setup().get()
        idle()
        save(a.window.decorView, name, phoneW, phoneH)
    }

    @Test fun mediaLight() = media("media-light")

    @Test fun mediaDark() { RuntimeEnvironment.setQualifiers("+night"); media("media-dark") }

    @Test fun mediaLightEnglish() { Prefs(app).uiLang = "en"; media("media-light-en") }

    /** the same screen while the app's own voice plays: the bars come from SAMPLE levels fed to AppState.voiceLevel */
    @Test fun mediaSpeakingSample() {
        listening()
        val a = Robolectric.buildActivity(MediaActivity::class.java).setup().get()
        val levels = floatArrayOf(0.02f, 0.08f, 0.2f, 0.35f, 0.15f, 0.4f, 0.25f, 0.1f, 0.3f, 0.45f, 0.2f, 0.06f, 0.28f, 0.38f, 0.12f, 0.33f, 0.22f, 0.3f)
        for (l in levels) { AppState.voiceLevel = l; shadowOf(Looper.getMainLooper()).idleFor(60, TimeUnit.MILLISECONDS) }
        shadowOf(Looper.getMainLooper()).idleFor(500, TimeUnit.MILLISECONDS) // the chip reads "speaking" while the level sounds
        save(a.window.decorView, "media-speaking-sample-light", phoneW, phoneH)
    }

    @Test fun mediaReconnectingDark() {
        RuntimeEnvironment.setQualifiers("+night")
        listening()
        AppState.update { it.copy(status = Status.RECONNECTING) }; idle()
        val a = Robolectric.buildActivity(MediaActivity::class.java).setup().get()
        idle()
        save(a.window.decorView, "media-reconnecting-dark", phoneW, phoneH)
    }

    @Test fun mediaStoppedLight() {
        AppState.sessionEnded(); idle()
        val a = Robolectric.buildActivity(MediaActivity::class.java).setup().get()
        idle()
        save(a.window.decorView, "media-stopped-light", phoneW, phoneH)
    }

    @Test fun floatingController() {
        listening()
        val ctx = ContextThemeWrapper(Prefs.localized(app), R.style.AppTheme)
        val prefs = Prefs(app).apply { overlaySubtitle = true }
        val v = LayoutInflater.from(ctx).inflate(R.layout.overlay, null)
        Overlay(ctx, prefs).bind(v, AppState.snapshot)
        val box = FrameLayout(ctx).apply {
            val p = (24 * app.resources.displayMetrics.density).toInt(); setPadding(p, p, p, p)
            addView(v, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT))
        }
        save(box, "floating-controller", phoneW, backdrop = true)
    }

    private val khmerLong = "សួស្តី តើអ្នកសុខសប្បាយជាទេ? ថ្ងៃនេះយើងនឹងនិយាយអំពីការធ្វើដំណើរទៅខេត្តសៀមរាប។"
    private val englishLong = "Hello, how are you? Today we will talk about travelling to Siem Reap province."

    private fun subtitles(name: String, layout: String, bg: String = "dark", long: Boolean = false) {
        val ctx = ContextThemeWrapper(Prefs.localized(app), R.style.AppTheme)
        val prefs = Prefs(app).apply { subDual = true; subLayout = layout; subBg = bg; subVisible = true }
        val timeline = SubtitleTimeline().apply { translated(1, if (long) khmerLong else khmer, if (long) englishLong else english, voiceWillSpeak = false) }
        val d = app.resources.displayMetrics.density
        val v = SubtitleOverlay(ctx, prefs, timeline).previewView((phoneW - 48 * d).toInt())
        shadowOf(Looper.getMainLooper()).idleFor(300, TimeUnit.MILLISECONDS) // let the ≤150 ms line fade finish
        val box = FrameLayout(ctx).apply {
            val p = (24 * d).toInt(); setPadding(p, p * 2, p, p * 2)
            addView(v, FrameLayout.LayoutParams(FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT, android.view.Gravity.CENTER_HORIZONTAL))
        }
        save(box, name, phoneW, backdrop = true)
    }

    @Test fun subtitlesCompact() = subtitles("subtitles-compact", "compact")
    @Test fun subtitlesCompactLong() = subtitles("subtitles-compact-long", "compact", long = true)
    @Test fun subtitlesExpanded() = subtitles("subtitles-expanded", "expanded", long = true)
    @Test fun subtitlesExpandedLight() = subtitles("subtitles-expanded-lightbg", "expanded", "light", long = true)

    /** the native update card of the web shell (static layout filled with a sample update; no WebView) */
    private fun updateCard(name: String) {
        val ctx = ContextThemeWrapper(Prefs.localized(app), R.style.AppTheme)
        val root = LayoutInflater.from(ctx).inflate(R.layout.activity_web, null)
        root.findViewById<View>(R.id.splash).visibility = View.GONE
        root.findViewById<View>(R.id.card).visibility = View.VISIBLE
        root.findViewById<TextView>(R.id.cardTitle).text = ctx.getString(R.string.update_available, "4.1.0")
        root.findViewById<TextView>(R.id.cardText).text = ctx.getString(R.string.update_downloading, 42)
        root.findViewById<ProgressBar>(R.id.cardProgress).apply { visibility = View.VISIBLE; progress = 420 }
        root.findViewById<Button>(R.id.cardPrimary).setText(R.string.update_install)
        save(root, name, phoneW, phoneH)
    }

    @Test fun updateCardLight() = updateCard("update-light")
    @Test fun updateCardDark() { RuntimeEnvironment.setQualifiers("+night"); updateCard("update-dark") }

    /** the one-time explanation before Android's own capture dialog (the capture permission guidance), as MediaActivity shows it */
    private fun captureExplanation(name: String) {
        val a = Robolectric.buildActivity(MediaActivity::class.java).setup().get()
        val dialog = android.app.AlertDialog.Builder(a).setTitle(R.string.explain_title).setMessage(R.string.explain_capture)
            .setPositiveButton(R.string.ok, null).setNegativeButton(R.string.cancel, null).show()
        idle()
        val decor = dialog.window!!.decorView
        decor.measure(View.MeasureSpec.makeMeasureSpec(phoneW, View.MeasureSpec.EXACTLY), View.MeasureSpec.makeMeasureSpec(0, View.MeasureSpec.UNSPECIFIED))
        decor.layout(0, 0, decor.measuredWidth, decor.measuredHeight)
        val pad = (48 * app.resources.displayMetrics.density).toInt()
        val bmp = Bitmap.createBitmap(phoneW, decor.measuredHeight + 2 * pad, Bitmap.Config.ARGB_8888)
        val c = Canvas(bmp)
        a.getDrawable(R.drawable.page)!!.apply { setBounds(0, 0, bmp.width, bmp.height); draw(c) }
        c.drawColor(0x66000000) // the dim Android puts behind a dialog
        c.translate(0f, pad.toFloat()); decor.draw(c)
        File(out, "android-$name.png").outputStream().use { bmp.compress(Bitmap.CompressFormat.PNG, 100, it) }
    }

    @Test fun captureExplanationLight() = captureExplanation("capture-guidance-light")
    @Test fun captureExplanationDark() { RuntimeEnvironment.setQualifiers("+night"); captureExplanation("capture-guidance-dark") }

    @Test fun advancedLight() {
        val a = Robolectric.buildActivity(AdvancedActivity::class.java).setup().get()
        idle()
        save(a.window.decorView, "advanced-light", phoneW, phoneH)
    }

    @Test fun advancedDark() {
        RuntimeEnvironment.setQualifiers("+night")
        val a = Robolectric.buildActivity(AdvancedActivity::class.java).setup().get()
        idle()
        save(a.window.decorView, "advanced-dark", phoneW, phoneH)
    }
}
