package com.chandyhack.khmerlive

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.res.ColorStateList
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ImageView
import android.widget.RadioGroup
import android.widget.SeekBar
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import com.chandyhack.khmerlive.core.ApiClient
import com.chandyhack.khmerlive.core.ApiException
import com.chandyhack.khmerlive.core.Langs

/**
 * The native live-media screen ("បកប្រែវីដេអូផ្ទាល់" when started from the web app, or opened from
 * the notification): status, last Khmer subtitles, Start/Stop, pause / replay / skip / bookmark,
 * and the media settings.
 *
 * Start order: device token (handed over by the web app's login via the bridge; the access-code
 * dialog is only a fallback) → "record audio" permission → notification permission (Android 13+,
 * optional) → one-time explanation → Android's capture dialog (phone-audio source) → the service.
 */
class MediaActivity : Activity() {
    private lateinit var prefs: Prefs
    private lateinit var tokens: TokenStore
    private lateinit var api: ApiClient
    private var binding = false
    private var localMessage = ""
    private val observer: (AppState.Snapshot) -> Unit = { render(it) }

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Prefs.localized(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this); tokens = TokenStore(this)
        api = ApiClient({ prefs.baseUrl }, { tokens.get() }, { prefs.spend })
        setContentView(R.layout.activity_media)
        EdgeToEdge.apply(this, findViewById(R.id.scroll))
        bindSettings()
        findViewById<View>(R.id.backButton).setOnClickListener { finish() }
        findViewById<Button>(R.id.startButton).setOnClickListener { if (AppState.snapshot.running) TranslateService.send(this, TranslateService.ACTION_STOP) else startFlow() }
        findViewById<Button>(R.id.pauseButton).setOnClickListener {
            TranslateService.send(this, if (AppState.snapshot.status == Status.PAUSED) TranslateService.ACTION_RESUME else TranslateService.ACTION_PAUSE)
        }
        findViewById<View>(R.id.replayButton).setOnClickListener { TranslateService.send(this, TranslateService.ACTION_REPLAY) }
        findViewById<View>(R.id.skipButton).setOnClickListener { TranslateService.send(this, TranslateService.ACTION_SKIP) }
        findViewById<View>(R.id.bookmarkButton).setOnClickListener { TranslateService.send(this, TranslateService.ACTION_BOOKMARK) }
        findViewById<View>(R.id.showOverlayButton).setOnClickListener { TranslateService.send(this, TranslateService.ACTION_SHOW_OVERLAY) }
        findViewById<View>(R.id.advancedButton).setOnClickListener { startActivity(Intent(this, AdvancedActivity::class.java)) }
        // started by the web app (bridge startMedia) with "start now": run the start flow once, not again after rotation
        if (savedInstanceState == null && intent.getBooleanExtra(EXTRA_AUTOSTART, false) && !AppState.snapshot.running) startFlow()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra(EXTRA_AUTOSTART, false) && !AppState.snapshot.running) startFlow()
    }

    override fun onStart() { super.onStart(); AppState.observe(observer) }
    override fun onStop() { AppState.unobserve(observer); super.onStop() }

    override fun onResume() {
        super.onResume()
        // back from the "display over other apps" settings page
        val sw = findViewById<Switch>(R.id.overlaySwitch)
        if (prefs.overlay && !Settings.canDrawOverlays(this)) { prefs.overlay = false; binding = true; sw.isChecked = false; binding = false }
        TranslateService.send(this, TranslateService.ACTION_REFRESH)
    }

    // ---- start flow -------------------------------------------------------------------------------

    private fun startFlow() {
        localMessage = ""
        if (tokens.get() == null) { askCode { startFlow() }; return }
        val need = ArrayList<String>()
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33 && !prefs.notificationsAsked && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.POST_NOTIFICATIONS)
        if (need.isNotEmpty()) { prefs.notificationsAsked = true; requestPermissions(need.toTypedArray(), REQ_PERMISSIONS); return }
        if (prefs.source == "mic") { TranslateService.start(this, "mic"); return }
        if (!prefs.captureExplained) {
            AlertDialog.Builder(this).setTitle(R.string.explain_title).setMessage(R.string.explain_capture)
                .setPositiveButton(R.string.ok) { _, _ -> prefs.captureExplained = true; requestCapture() }
                .setNegativeButton(R.string.cancel, null).show()
        } else requestCapture()
    }

    private fun requestCapture() {
        val mpm = getSystemService(MediaProjectionManager::class.java)
        // Android 14+ offers "one app" or "entire screen": only the whole display carries the sound of whatever is playing
        val intent = if (Build.VERSION.SDK_INT >= 34) mpm.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay()) else mpm.createScreenCaptureIntent()
        @Suppress("DEPRECATION") startActivityForResult(intent, REQ_CAPTURE)
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_CAPTURE) return
        if (resultCode == RESULT_OK && data != null) TranslateService.start(this, "media", resultCode, data)
        else showLocal(getString(R.string.perm_capture_denied))
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != REQ_PERMISSIONS) return
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) startFlow()
        else showLocal(getString(R.string.perm_audio_needed))
    }

    private fun askCode(then: () -> Unit) {
        val input = EditText(this).apply {
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS or InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD
            hint = getString(R.string.code_hint); textSize = 22f; setSingleLine()
            importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_NO
        }
        val pad = (20 * resources.displayMetrics.density).toInt()
        val box = android.widget.FrameLayout(this).apply { setPadding(pad, pad / 2, pad, 0); addView(input) }
        AlertDialog.Builder(this).setTitle(R.string.code_title).setMessage(R.string.code_explain).setView(box)
            .setPositiveButton(R.string.ok) { _, _ ->
                val code = input.text.toString().trim()
                if (code.isEmpty()) return@setPositiveButton
                showLocal(getString(R.string.code_checking))
                Thread {
                    val error: String? = try { tokens.set(api.auth(code).token); null } catch (e: ApiException) {
                        getString(when { e.status == 429 -> R.string.code_too_many; e.code == "https_required" -> R.string.m_https; else -> R.string.code_wrong })
                    } catch (e: Exception) { getString(R.string.no_internet) }
                    runOnUiThread { if (error == null) { showLocal(""); then() } else showLocal(error) }
                }.start()
            }
            .setNegativeButton(R.string.cancel, null).show()
    }

    private fun showLocal(text: String) { localMessage = text; render(AppState.snapshot) }

    // ---- screen -----------------------------------------------------------------------------------

    private fun render(s: AppState.Snapshot) {
        val km = prefs.uiLang == "km"
        findViewById<TextView>(R.id.statusText).text = TranslateService.statusText(this, s.status)
        findViewById<ImageView>(R.id.stateDot).imageTintList = ColorStateList.valueOf(getColor(when (s.status) {
            Status.LISTENING, Status.TRANSLATING -> R.color.overlay_live
            Status.IDLE, Status.PAUSED, Status.CALL -> R.color.hero_dim
            else -> R.color.overlay_wait
        }))
        findViewById<TextView>(R.id.langText).text = when {
            !s.running -> ""
            s.notice.isNotEmpty() -> s.notice
            s.lang.isEmpty() || s.lang == "und" -> getString(R.string.lang_unknown)
            else -> getString(R.string.lang_detected, Langs.name(s.lang, km))
        }
        val msg = listOf(localMessage, s.message, s.hint).filter { it.isNotEmpty() }.joinToString("\n\n")
        findViewById<TextView>(R.id.messageText).apply { text = msg; visibility = if (msg.isEmpty()) View.GONE else View.VISIBLE }

        findViewById<Button>(R.id.startButton).apply {
            setText(if (s.running) R.string.stop else R.string.start)
            setBackgroundResource(if (s.running) R.drawable.btn_stop else R.drawable.btn_start)
            setTextColor(getColor(if (s.running) R.color.hero_text else R.color.on_steel))
        }
        val controls = s.running && s.status != Status.STARTING
        findViewById<View>(R.id.controls).visibility = if (controls) View.VISIBLE else View.GONE
        findViewById<Button>(R.id.pauseButton).setText(if (s.status == Status.PAUSED) R.string.resume else R.string.pause)
        findViewById<View>(R.id.replayButton).isEnabled = s.lastKhmer.isNotEmpty() && s.status != Status.PAUSED
        findViewById<View>(R.id.skipButton).isEnabled = s.status != Status.PAUSED
        findViewById<View>(R.id.showOverlayButton).visibility = if (s.running && s.overlayHidden && prefs.overlay) View.VISIBLE else View.GONE
        // subtitles keep digits; a sentence whose translation failed shows the original words and says so
        val lines = s.lines.map { l -> when { l.khmer != null -> l.khmer; l.failed -> l.source + " " + getString(R.string.failed_suffix); else -> "… " + l.source } }
        findViewById<TextView>(R.id.subtitleText).apply {
            text = if (lines.isEmpty()) getString(R.string.subtitles_empty) else lines.joinToString("\n")
            setTextColor(getColor(if (lines.isEmpty()) R.color.hero_dim else R.color.hero_text))
        }
        findViewById<TextView>(R.id.voiceText).apply {
            visibility = if (s.running && s.voiceKnown) View.VISIBLE else View.GONE
            text = getString(R.string.voice_line, getString(when (s.voiceEngine) { "azure" -> R.string.engine_azure; "device" -> R.string.engine_device; else -> R.string.engine_none }))
        }
        findViewById<TextView>(R.id.usageText).apply {
            val n = s.remainingRequests
            visibility = if (n != null) View.VISIBLE else View.GONE
            // never shown as a fact: it is either the provider's own number or this server's estimate, and the minutes are derived from it
            if (n != null) text = getString(R.string.usage_line, (n * s.paceSeconds / 60).toInt(), n, getString(if (s.remainingSource == "reported") R.string.usage_reported else R.string.usage_estimated))
        }
        for (id in intArrayOf(R.id.sourceMedia, R.id.sourceMic)) findViewById<View>(id).isEnabled = !s.running
        findViewById<View>(R.id.sourceLocked).visibility = if (s.running) View.VISIBLE else View.GONE
    }

    private fun radio(groupId: Int, current: String, map: Map<Int, String>, onChange: (String) -> Unit) {
        val g = findViewById<RadioGroup>(groupId)
        map.entries.firstOrNull { it.value == current }?.let { g.check(it.key) }
        g.setOnCheckedChangeListener { _, id -> if (!binding) map[id]?.let { onChange(it); TranslateService.send(this, TranslateService.ACTION_REFRESH) } }
    }

    private fun switch(id: Int, value: Boolean, onChange: (Boolean) -> Unit) = findViewById<Switch>(id).apply {
        isChecked = value
        setOnCheckedChangeListener { _, on -> if (!binding) onChange(on) }
    }

    private fun bindSettings() {
        binding = true
        radio(R.id.sourceGroup, prefs.source, mapOf(R.id.sourceMedia to "media", R.id.sourceMic to "mic")) { prefs.source = it }
        radio(R.id.modeGroup, prefs.audioMode, mapOf(R.id.modePriority to "priority", R.id.modeMixed to "mixed", R.id.modeOnly to "only")) { prefs.audioMode = it }
        radio(R.id.voiceGroup, prefs.voice, mapOf(R.id.voiceFemale to "female", R.id.voiceMale to "male")) { prefs.voice = it }

        val speedLabel = findViewById<TextView>(R.id.speedLabel)
        findViewById<SeekBar>(R.id.speedBar).apply {
            progress = (prefs.speed - 70) / 5
            speedLabel.text = getString(R.string.speed_title, prefs.speed)
            setOnSeekBarChangeListener(seek { p -> prefs.speed = 70 + p * 5; speedLabel.text = getString(R.string.speed_title, prefs.speed) })
        }
        val volumeLabel = findViewById<TextView>(R.id.volumeLabel)
        findViewById<SeekBar>(R.id.volumeBar).apply {
            progress = (prefs.volume - 20) / 10
            volumeLabel.text = getString(R.string.volume_title, prefs.volume)
            setOnSeekBarChangeListener(seek { p -> prefs.volume = 20 + p * 10; volumeLabel.text = getString(R.string.volume_title, prefs.volume) })
        }

        switch(R.id.overlaySwitch, prefs.overlay && Settings.canDrawOverlays(this)) { on ->
            prefs.overlay = on
            if (on && !Settings.canDrawOverlays(this)) {
                Toast.makeText(this, R.string.overlay_perm_needed, Toast.LENGTH_LONG).show()
                try { startActivity(Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, Uri.parse("package:$packageName"))) } catch (_: Exception) { }
            } else TranslateService.send(this, TranslateService.ACTION_REFRESH)
        }
        switch(R.id.overlaySubtitleSwitch, prefs.overlaySubtitle) { prefs.overlaySubtitle = it; TranslateService.send(this, TranslateService.ACTION_REFRESH) }
        switch(R.id.transitionSwitch, prefs.detectTransitions) { prefs.detectTransitions = it }
        switch(R.id.musicSwitch, prefs.skipMusic) { prefs.skipMusic = it }
        binding = false
    }

    private fun seek(f: (Int) -> Unit) = object : SeekBar.OnSeekBarChangeListener {
        override fun onProgressChanged(sb: SeekBar?, p: Int, fromUser: Boolean) { if (fromUser) f(p) }
        override fun onStartTrackingTouch(sb: SeekBar?) {}
        override fun onStopTrackingTouch(sb: SeekBar?) {}
    }

    companion object {
        const val EXTRA_AUTOSTART = "autostart"
        private const val REQ_PERMISSIONS = 10
        private const val REQ_CAPTURE = 11
    }
}
