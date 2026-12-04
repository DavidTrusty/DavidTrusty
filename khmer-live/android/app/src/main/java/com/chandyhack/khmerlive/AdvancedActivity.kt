package com.chandyhack.khmerlive

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.EditText
import android.widget.ProgressBar
import android.widget.RadioGroup
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import com.chandyhack.khmerlive.update.UpdateMachine
import com.chandyhack.khmerlive.update.Updater
import com.chandyhack.khmerlive.web.OriginGuard

/**
 * Native "advanced" screen (kept out of the father's way: long-press the logo on the splash or the
 * offline page, or "កម្រិតខ្ពស់" on the live-media screen): web address, API address, access code,
 * spending request, pace, voice channel, language, updates, version.
 */
class AdvancedActivity : Activity() {
    private lateinit var prefs: Prefs
    private lateinit var tokens: TokenStore
    private lateinit var updater: Updater
    private var binding = false
    private val listener: (UpdateMachine.Snapshot) -> Unit = { runOnUiThread { renderUpdate() } }

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Prefs.localized(base))

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this); tokens = TokenStore(this); updater = Updater.get(this)
        setContentView(R.layout.activity_advanced)
        EdgeToEdge.apply(this, findViewById(R.id.scroll))
        findViewById<View>(R.id.backButton).setOnClickListener { finish() }
        findViewById<View>(R.id.debugNotice).visibility = if ((applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0) View.VISIBLE else View.GONE

        val webEdit = findViewById<EditText>(R.id.webEdit).apply { setText(prefs.webUrl) }
        findViewById<Button>(R.id.webSave).setOnClickListener {
            val v = OriginGuard.normaliseBase(webEdit.text.toString())
            if (v == null) { Toast.makeText(this, R.string.m_https, Toast.LENGTH_LONG).show(); return@setOnClickListener }
            prefs.webUrl = v; webEdit.setText(v)
            Toast.makeText(this, R.string.saved, Toast.LENGTH_SHORT).show()
        }
        findViewById<Button>(R.id.webReset).setOnClickListener {
            prefs.webUrl = BuildConfig.DEFAULT_WEB_URL; webEdit.setText(prefs.webUrl)
            Toast.makeText(this, R.string.saved, Toast.LENGTH_SHORT).show()
        }

        val server = findViewById<EditText>(R.id.serverEdit).apply { setText(prefs.baseUrl) }
        findViewById<Button>(R.id.serverSave).setOnClickListener {
            val v = OriginGuard.apiBase(server.text.toString().trim().ifEmpty { Prefs.DEFAULT_BASE })
            if (v == null) { Toast.makeText(this, R.string.m_https, Toast.LENGTH_LONG).show(); return@setOnClickListener }
            if (v != prefs.baseUrl) { prefs.baseUrl = v; tokens.clear() } // a token belongs to the server that issued it
            server.setText(prefs.baseUrl)
            Toast.makeText(this, R.string.saved, Toast.LENGTH_SHORT).show()
        }
        findViewById<Button>(R.id.changeCode).setOnClickListener {
            tokens.clear() // the next Start on the live-media screen asks for the code (or the web app hands over a new session)
            Toast.makeText(this, R.string.code_cleared, Toast.LENGTH_LONG).show()
        }

        binding = true
        radio(R.id.spendGroup, prefs.spend, mapOf(R.id.spendFree to "free", R.id.spendAuto to "automatic", R.id.spendPremium to "premium")) { prefs.spend = it }
        radio(R.id.paceGroup, prefs.pace, mapOf(R.id.paceFast to "fast", R.id.paceBalanced to "balanced", R.id.paceSaver to "saver")) { prefs.pace = it }
        radio(R.id.channelGroup, prefs.voiceChannel, mapOf(R.id.channelAssistant to "assistant", R.id.channelMedia to "media")) { prefs.voiceChannel = it }
        radio(R.id.uiLangGroup, prefs.uiLang, mapOf(R.id.uiLangKm to "km", R.id.uiLangEn to "en")) { prefs.uiLang = it; recreate() }
        switch(R.id.pauseOnUnplugSwitch, prefs.pauseOnUnplug) { prefs.pauseOnUnplug = it }
        switch(R.id.resumeOnReconnectSwitch, prefs.resumeOnReconnect) { prefs.resumeOnReconnect = it }
        binding = false

        findViewById<View>(R.id.openMedia).setOnClickListener { startActivity(Intent(this, MediaActivity::class.java)) }
        findViewById<Button>(R.id.updateCheck).setOnClickListener { updater.check(force = true) }
        findViewById<Button>(R.id.updateInstall).setOnClickListener { updater.start() }
        findViewById<TextView>(R.id.versionText).text = getString(R.string.version_line, BuildConfig.VERSION_NAME + " (" + BuildConfig.VERSION_CODE + ")") +
            "\n" + getString(R.string.privacy_note)
    }

    override fun onStart() { super.onStart(); updater.machine.listen(listener); renderUpdate() }
    override fun onStop() { updater.machine.unlisten(listener); super.onStop() }
    override fun onResume() { super.onResume(); updater.onAppResumed() }

    private fun renderUpdate() {
        val s = updater.machine.snapshot
        val m = s.available
        val text = when {
            s.state == UpdateMachine.State.CHECKING -> getString(R.string.update_checking)
            s.state == UpdateMachine.State.DOWNLOADING -> getString(R.string.update_downloading, (s.progress * 100).toInt())
            s.state == UpdateMachine.State.VERIFYING -> getString(R.string.update_verifying)
            s.state == UpdateMachine.State.INSTALLING -> getString(R.string.update_installing)
            s.state == UpdateMachine.State.ERROR -> Updater.errorText(this, s.error)
            m != null -> getString(R.string.update_available, m.versionName) + "\n" + (if (prefs.uiLang == "en") m.notesEn else m.notesKm)
            s.checkedAt > 0 -> getString(R.string.update_none, BuildConfig.VERSION_NAME)
            else -> getString(R.string.update_never, BuildConfig.VERSION_NAME)
        }
        findViewById<TextView>(R.id.updateText).text = text
        findViewById<ProgressBar>(R.id.updateProgress).apply {
            visibility = if (s.state == UpdateMachine.State.DOWNLOADING) View.VISIBLE else View.GONE
            progress = (s.progress * 1000).toInt()
        }
        findViewById<View>(R.id.updateInstall).visibility = if (m != null && !updater.machine.busy && s.error != "migration") View.VISIBLE else View.GONE
        findViewById<View>(R.id.updateCheck).isEnabled = !updater.machine.busy
    }

    private fun switch(id: Int, value: Boolean, onChange: (Boolean) -> Unit) = findViewById<Switch>(id).apply {
        isChecked = value
        setOnCheckedChangeListener { _, on -> if (!binding) onChange(on) }
    }

    private fun radio(groupId: Int, current: String, map: Map<Int, String>, onChange: (String) -> Unit) {
        val g = findViewById<RadioGroup>(groupId)
        map.entries.firstOrNull { it.value == current }?.let { g.check(it.key) }
        g.setOnCheckedChangeListener { _, id -> if (!binding) map[id]?.let { onChange(it); TranslateService.send(this, TranslateService.ACTION_REFRESH) } }
    }
}
