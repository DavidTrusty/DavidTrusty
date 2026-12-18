package com.chandyhack.khmerlive

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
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
import com.chandyhack.khmerlive.core.AzureTokenCache
import com.chandyhack.khmerlive.core.CancelToken
import com.chandyhack.khmerlive.core.ErrorMessages
import com.chandyhack.khmerlive.core.LagStatus
import com.chandyhack.khmerlive.core.Langs
import com.chandyhack.khmerlive.core.UsageMeter
import com.chandyhack.khmerlive.core.VoiceEngine
import com.chandyhack.khmerlive.core.KhmerSpeech
import com.chandyhack.khmerlive.core.LiveMetrics
import com.chandyhack.khmerlive.core.VoiceBoost
import com.chandyhack.khmerlive.core.VoicePreview
import com.chandyhack.khmerlive.core.LiveLook
import com.chandyhack.khmerlive.core.SessionClock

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
    /** the start was stopped because the microphone permission was missing; cleared the moment it is granted */
    private var waitingForMic = false
    private var permAskedAt = 0L
    private var askedPermissions: List<String> = emptyList()
    @Volatile private var previewing = false
    private val observer: (AppState.Snapshot) -> Unit = { render(it) }
    // 4.1: state chip (speaking = the app's own voice is sounding) and session time, refreshed twice a second while a
    // session runs and the screen is visible; nothing runs when the session has ended
    private val speakingHold = LiveLook.SpeakingHold()
    private var shownLook: LiveLook.Look? = null
    private var shownSubtitle = ""
    private val ui = android.os.Handler(android.os.Looper.getMainLooper())
    private var visible = false
    private val clockTick = object : Runnable {
        override fun run() {
            if (!visible || !AppState.snapshot.running) return
            renderLive(AppState.snapshot)
            ui.postDelayed(this, 500)
        }
    }

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Prefs.localized(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this); tokens = TokenStore(this)
        api = ApiClient({ prefs.baseUrl }, { tokens.get() }, { prefs.spend }, register = { prefs.register }, glossary = { prefs.glossary })
        setContentView(R.layout.activity_media)
        EdgeToEdge.apply(this, findViewById(R.id.scroll))
        // 3.3.3: Live Media is the device's internal sound only. The microphone source that this screen offered is
        // gone (microphone translation is the separate Live interpreter), and a saved "mic" choice is reset.
        prefs.source = "media"
        bindSettings()
        findViewById<View>(R.id.sourceGroup).visibility = View.GONE
        findViewById<View>(R.id.sourceTitle).visibility = View.GONE
        findViewById<View>(R.id.backButton).setOnClickListener { finish() }
        findViewById<Button>(R.id.startButton).setOnClickListener { if (AppState.snapshot.running) TranslateService.send(this, TranslateService.ACTION_STOP) else startFlow() }
        findViewById<Button>(R.id.pauseButton).setOnClickListener {
            TranslateService.send(this, if (AppState.snapshot.status == Status.PAUSED) TranslateService.ACTION_RESUME else TranslateService.ACTION_PAUSE)
        }
        findViewById<View>(R.id.replayButton).setOnClickListener { TranslateService.send(this, TranslateService.ACTION_REPLAY) }
        findViewById<View>(R.id.skipButton).setOnClickListener { TranslateService.send(this, TranslateService.ACTION_SKIP) }
        findViewById<View>(R.id.bookmarkButton).setOnClickListener { TranslateService.send(this, TranslateService.ACTION_BOOKMARK) }
        findViewById<View>(R.id.showOverlayButton).setOnClickListener { TranslateService.send(this, TranslateService.ACTION_SHOW_OVERLAY) }
        findViewById<View>(R.id.testFemale).setOnClickListener { testVoice("female") }
        findViewById<View>(R.id.testMale).setOnClickListener { testVoice("male") }
        findViewById<View>(R.id.testDevice).setOnClickListener { testVoice("device") }
        findViewById<View>(R.id.advancedButton).setOnClickListener { startActivity(Intent(this, AdvancedActivity::class.java)) }
        // started by the web app (bridge startMedia) with "start now": run the start flow once, not again after rotation
        if (savedInstanceState == null && intent.getBooleanExtra(EXTRA_AUTOSTART, false) && !AppState.snapshot.running) startFlow()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        if (intent.getBooleanExtra(EXTRA_AUTOSTART, false) && !AppState.snapshot.running) startFlow()
    }

    override fun onStart() { super.onStart(); visible = true; AppState.observe(observer) }
    override fun onStop() { visible = false; ui.removeCallbacks(clockTick); AppState.unobserve(observer); super.onStop() }

    override fun onResume() {
        super.onResume()
        // back from the "display over other apps" settings page
        val sw = findViewById<Switch>(R.id.overlaySwitch)
        if (prefs.overlay && !Settings.canDrawOverlays(this)) { prefs.overlay = false; binding = true; sw.isChecked = false; binding = false }
        TranslateService.send(this, TranslateService.ACTION_REFRESH)
        refreshPermissionMessage()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) refreshPermissionMessage() // split screen / foldable: Settings may have been open next to the app
    }

    /** Back from Settings with the microphone allowed: the stale "permission needed" message goes away at once. */
    private fun refreshPermissionMessage() {
        if (!waitingForMic || !PermissionStatus.granted(this, Manifest.permission.RECORD_AUDIO)) return
        waitingForMic = false
        showLocal(getString(R.string.perm_granted_now, getString(R.string.perm_name_microphone)))
    }

    // ---- start flow -------------------------------------------------------------------------------

    private fun startFlow() {
        localMessage = ""
        if (tokens.get() == null) { askCode { startFlow() }; return }
        val need = ArrayList<String>()
        if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECORD_AUDIO)
        if (Build.VERSION.SDK_INT >= 33 && !prefs.notificationsAsked && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.POST_NOTIFICATIONS)
        if (need.isNotEmpty()) {
            // the microphone permission is required by Android for any audio capture; notifications are optional and never block
            if (Manifest.permission.RECORD_AUDIO !in need) { prefs.notificationsAsked = true; requestPermissions(need.toTypedArray(), REQ_NOTIFICATIONS_ONLY); return } // whatever the answer, the start continues
            else { prefs.notificationsAsked = true; permAskedAt = android.os.SystemClock.elapsedRealtime(); askedPermissions = need; requestPermissions(need.toTypedArray(), REQ_PERMISSIONS); return }
        }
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
        com.chandyhack.khmerlive.core.LiveMetrics.consent = "asked"
        try { @Suppress("DEPRECATION") startActivityForResult(intent, REQ_CAPTURE) }
        catch (e: Exception) {
            // a system without the standard sharing dialog (heavily modified Android): say so instead of doing nothing
            com.chandyhack.khmerlive.core.LiveMetrics.consent = "denied"
            showLocal(getString(R.string.capture_dialog_missing))
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_CAPTURE) return
        if (resultCode == RESULT_OK && data != null) { com.chandyhack.khmerlive.core.LiveMetrics.consent = "granted"; TranslateService.start(this, "media", resultCode, data) }
        else { com.chandyhack.khmerlive.core.LiveMetrics.consent = "denied"; showLocal(getString(R.string.perm_capture_denied)) }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_NOTIFICATIONS_ONLY) { startFlow(); return }
        if (requestCode != REQ_PERMISSIONS) return
        val blocked = PermissionStatus.noteResult(this, prefs, askedPermissions, android.os.SystemClock.elapsedRealtime() - permAskedAt)
        if (PermissionStatus.granted(this, Manifest.permission.RECORD_AUDIO)) { waitingForMic = false; startFlow(); return }
        waitingForMic = true
        showLocal(getString(R.string.perm_mic_needed_media))
        if (Manifest.permission.RECORD_AUDIO in blocked) PermissionStatus.blockedDialog(this, Manifest.permission.RECORD_AUDIO)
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

    // ---- voice preview ----------------------------------------------------------------------------

    /**
     * "Test voice": a fixed short Khmer sentence through the same voice engines as a session — the
     * engines and their order come from the server (api/session.php), the natural voice only with a
     * token the server grants for the current spending mode (free by default). When it is refused the
     * phone's own voice speaks, with the usual message. Never while a translation is running.
     */
    private fun testVoice(kind: String) {
        if (previewing || AppState.snapshot.running) return
        if (tokens.get() == null) { askCode { testVoice(kind) }; return }
        previewing = true
        showLocal(getString(R.string.voice_testing))
        val sample = KhmerSpeech.polish(getString(R.string.voice_sample))
        Thread({
            var msg = ""
            var azure: AzureVoiceEngine? = null; var device: DeviceVoiceEngine? = null; var player: PcmPlayer? = null
            val meter = UsageMeter()
            try {
                val info = api.session()
                if (!VoicePreview.allowed(info)) msg = getString(R.string.m_simulated)
                else {
                    val focus = FocusController(this, voiceAttributes(prefs))
                    val p = PcmPlayer(voiceAttributes(prefs), { prefs.volume }, { VoiceBoost.of(prefs.voiceBoost) }, { focus.headphones() }).also { player = it }
                    // exactly the voice asked for: a preview never plays another voice in its place
                    val engine: VoiceEngine? = when {
                        kind == "device" -> DeviceVoiceEngine(this, p) { prefs.volume }.also { device = it }.takeIf { it.available() }
                        "azure" in VoicePreview.engines(info) -> AzureVoiceEngine(AzureTokenCache({ api.azureToken() }, fetchAvoiding = { res -> api.azureToken(res) }), info.azureRegion, { VoicePreview.voiceName(info, kind) }, meter, p).also { azure = it }
                        else -> null
                    }
                    if (engine == null) msg = getString(if (kind == "device") R.string.preview_device_none else R.string.preview_azure_off)
                    else try {
                        engine.play(engine.prepare(sample, prefs.speed / 100.0), CancelToken())
                        msg = getString(R.string.preview_played, if (kind == "device") getString(R.string.engine_device) + " · " + (device?.description ?: "") else VoicePreview.voiceName(info, kind))
                    } catch (e: ApiException) { throw e } catch (e: Exception) {
                        msg = getString(R.string.preview_failed, LiveMetrics.lastVoiceError.ifEmpty { e.javaClass.simpleName })
                    }
                }
            } catch (e: ApiException) {
                val k = ErrorMessages.key(e)
                if (k == ErrorMessages.Key.UNAUTHORIZED) tokens.clear()
                msg = TranslateService.errorText(this, k)
            } catch (e: Exception) {
                msg = getString(R.string.no_internet)
            } finally {
                azure?.close(); device?.close(); player?.release()
                // the natural voice's characters count against the free allowance: report them like a session does
                if (tokens.get() != null) meter.flush { r -> api.usage(r.listenSeconds, r.azureChars, azureRes = r.azureRes) }
            }
            runOnUiThread { previewing = false; showLocal(msg) }
        }, "kl-voice-test").start()
    }

    // ---- screen -----------------------------------------------------------------------------------

    private fun render(s: AppState.Snapshot) {
        val km = prefs.uiLang == "km"
        val active = s.status == Status.LISTENING || s.status == Status.TRANSLATING
        val lagSec = if (active) LagStatus.badgeSeconds(s.lagMs) else 0
        findViewById<TextView>(R.id.lagText).apply {
            visibility = if (lagSec > 0) View.VISIBLE else View.GONE
            text = getString(R.string.lag_badge, lagSec)
            contentDescription = getString(R.string.lag_description, lagSec)
            setTextColor(getColor(if (LagStatus.offerCatchUp(s.lagMs)) R.color.reconnect_text else R.color.text2)) // amber only as a warning
        }
        renderLive(s)
        if (s.running) { ui.removeCallbacks(clockTick); if (visible) ui.postDelayed(clockTick, 500) } else ui.removeCallbacks(clockTick)
        findViewById<TextView>(R.id.langText).apply {
            text = when {
                !s.running -> ""
                s.notice.isNotEmpty() -> s.notice
                s.lang.isEmpty() || s.lang == "und" -> getString(R.string.lang_unknown)
                else -> getString(R.string.lang_detected, Langs.name(s.lang, km))
            }
            visibility = if (text.isEmpty()) View.GONE else View.VISIBLE
        }
        val reason = if (s.status == Status.PAUSED) s.pauseReason else ""
        val msg = listOf(localMessage, reason, s.message, s.hint).filter { it.isNotEmpty() }.joinToString("\n\n")
        findViewById<TextView>(R.id.messageText).apply { text = msg; visibility = if (msg.isEmpty()) View.GONE else View.VISIBLE }

        findViewById<Button>(R.id.startButton).apply {
            setText(if (s.running) R.string.stop else R.string.start)
            setBackgroundResource(if (s.running) R.drawable.btn_stop else R.drawable.btn_start)
            setTextColor(getColor(if (s.running) R.color.on_recording else R.color.on_steel))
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
            val next = if (lines.isEmpty()) getString(R.string.subtitles_empty) else lines.joinToString("\n")
            val changed = next != shownSubtitle
            text = next; shownSubtitle = next // the text is shown at once; the fade below only moves its alpha
            setTextColor(getColor(if (lines.isEmpty()) R.color.hero_dim else R.color.hero_text))
            if (changed && lines.isNotEmpty()) Prism.fadeIn(this)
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
        for (id in intArrayOf(R.id.testFemale, R.id.testMale, R.id.testDevice)) findViewById<View>(id).isEnabled = !s.running && !previewing
    }

    /**
     * 4.1: the state chip, the connection line and the session time. Only real states: the status the service
     * publishes, "speaking" while the app's own voice player reports sound, the time since the session really started
     * (LiveMetrics.startedAt), hidden as soon as the session has ended.
     */
    private fun renderLive(s: AppState.Snapshot) {
        val speaking = s.running && speakingHold.update(AppState.voiceLevel, android.os.SystemClock.elapsedRealtime())
        if (!s.running) speakingHold.reset()
        val look = LiveLook.of(s.status.name, speaking)
        val status = findViewById<TextView>(R.id.statusText)
        status.text = if (look == LiveLook.Look.SPEAKING) getString(R.string.st_speaking) else TranslateService.statusText(this, s.status)
        if (look != shownLook) {
            val first = shownLook == null
            shownLook = look
            findViewById<View>(R.id.stateChip).background = Prism.chip(this, look)
            findViewById<ImageView>(R.id.stateDot).setImageDrawable(Prism.dot(this, look))
            status.setTextColor(Prism.chipText(this, look))
            if (!first) Prism.fadeIn(findViewById(R.id.stateChip))
        }
        val conn = LiveLook.connection(s.status.name)
        findViewById<View>(R.id.connRow).visibility = if (conn == LiveLook.Conn.NONE) View.GONE else View.VISIBLE
        if (conn != LiveLook.Conn.NONE) {
            findViewById<ImageView>(R.id.connDot).setImageDrawable(Prism.dot(this, Prism.connLook(conn)))
            findViewById<TextView>(R.id.connText).apply {
                setText(when (conn) {
                    LiveLook.Conn.CONNECTING -> R.string.conn_connecting
                    LiveLook.Conn.RECONNECTING -> R.string.conn_reconnecting
                    LiveLook.Conn.OFFLINE -> R.string.conn_offline
                    LiveLook.Conn.WAITING -> R.string.conn_waiting
                    LiveLook.Conn.UNREACHABLE -> R.string.conn_unreachable
                    LiveLook.Conn.SERVICE -> R.string.conn_service
                    else -> R.string.conn_online
                })
                setTextColor(getColor(if (conn == LiveLook.Conn.RECONNECTING || conn == LiveLook.Conn.OFFLINE || conn == LiveLook.Conn.UNREACHABLE || conn == LiveLook.Conn.SERVICE) R.color.reconnect_text else R.color.text2))
            }
        }
        val elapsed = SessionClock.elapsed(s.running, LiveMetrics.startedAt, System.currentTimeMillis())
        findViewById<TextView>(R.id.durationText).apply {
            visibility = if (elapsed == null) View.GONE else View.VISIBLE
            if (elapsed != null) {
                val t = SessionClock.format(elapsed)
                if (text.toString() != t) { text = t; contentDescription = getString(R.string.duration_description, t) }
            }
        }
    }

    private fun radio(groupId: Int, current: String, map: Map<Int, String>, onChange: (String) -> Unit) {
        val g = findViewById<RadioGroup>(groupId)
        map.entries.firstOrNull { it.value == current }?.let { g.check(it.key) }
        g.setOnCheckedChangeListener { _, id -> if (!binding) map[id]?.let { onChange(it); TranslateService.send(this, TranslateService.ACTION_REFRESH) } }
    }

    /** What the chosen voice matching really does with the chosen engine: said plainly, limits included. */
    private fun matchNote() {
        val gemini = prefs.engine == "gemini"
        findViewById<TextView>(R.id.voiceMatchNote).setText(when (prefs.voiceMatch) {
            "auto" -> if (gemini) R.string.vm_auto_gem else R.string.vm_auto_std
            "original" -> if (gemini) R.string.vm_original_gem else R.string.vm_original_std
            else -> if (gemini) R.string.vm_fixed_gem else R.string.vm_fixed_std
        })
    }

    private fun switch(id: Int, value: Boolean, onChange: (Boolean) -> Unit) = findViewById<Switch>(id).apply {
        isChecked = value
        setOnCheckedChangeListener { _, on -> if (!binding) onChange(on) }
    }

    private fun bindSettings() {
        binding = true
        radio(R.id.sourceGroup, prefs.source, mapOf(R.id.sourceMedia to "media", R.id.sourceMic to "mic")) { prefs.source = it }
        radio(R.id.modeGroup, prefs.audioMode, mapOf(R.id.modePriority to "priority", R.id.modeMixed to "mixed", R.id.modeOnly to "only")) { prefs.audioMode = it }
        // 3.6: one choice for the voice — Smart Dubbing, the original voice style (Gemini Live), or a fixed voice
        radio(R.id.voiceGroup, prefs.voiceMatch, mapOf(R.id.voiceAuto to "auto", R.id.voiceOriginal to "original", R.id.voiceFemale to "female", R.id.voiceMale to "male")) { prefs.voiceMatch = it; matchNote() }
        matchNote()
        radio(R.id.boostGroup, prefs.voiceBoost, mapOf(R.id.boostNormal to "normal", R.id.boostEnhanced to "enhanced", R.id.boostStrong to "strong", R.id.boostMax to "maximum")) { prefs.voiceBoost = it }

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
        private const val REQ_NOTIFICATIONS_ONLY = 12
    }
}
