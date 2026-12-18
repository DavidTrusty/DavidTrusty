package com.chandyhack.khmerlive

import android.content.Context
import android.content.SharedPreferences
import android.content.res.Configuration
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import java.util.Locale
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Everything the user chose. Remembered between starts; nothing about what was watched is kept. */
class Prefs(ctx: Context) {
    // applicationContext can still be null while a component is being attached
    private val sp: SharedPreferences = (ctx.applicationContext ?: ctx).getSharedPreferences("settings", Context.MODE_PRIVATE)

    private fun str(key: String, def: String, allowed: Set<String>? = null): String =
        (sp.getString(key, def) ?: def).let { if (allowed != null && it !in allowed) def else it }
    private fun put(key: String, v: String) = sp.edit().putString(key, v).apply()

    var baseUrl: String
        get() = str("baseUrl", DEFAULT_BASE).ifBlank { DEFAULT_BASE }
        set(v) = put("baseUrl", v.trim())
    /** "media" = other apps' playback, "mic" = built-in microphone */
    var source: String get() = str("source", "media", setOf("media", "mic")); set(v) = put("source", v)
    /** "priority" | "mixed" | "only" */
    var audioMode: String get() = str("audioMode", "priority", setOf("priority", "mixed", "only")); set(v) = put("audioMode", v)
    var voice: String get() = str("voice", "female", setOf("female", "male"))
        set(v) { put("voice", v); if (str("voiceMatch", "", setOf("", "auto", "original", "male", "female")).let { it == "male" || it == "female" }) put("voiceMatch", v) }
    /**
     * 3.6 voice matching (Live media): "auto" (Smart Dubbing) | "original" (voice style, Gemini Live) | "male" | "female".
     * Until the user chooses, it is the fixed voice already saved: nothing changes by itself after the update.
     * "male" / "female" here and [voice] are one choice.
     */
    var voiceMatch: String
        get() = str("voiceMatch", "", setOf("", "auto", "original", "male", "female")).ifEmpty { voice }
        set(v) { if (v in setOf("auto", "original", "male", "female")) { put("voiceMatch", v); if (v == "male" || v == "female") put("voice", v) } }
    /** spending mode asked of the server; "free" unless the user deliberately changed it in the advanced area */
    var spend: String get() = str("spend", "free", setOf("free", "automatic", "premium")); set(v) = put("spend", v)
    var pace: String get() = str("pace", "balanced", setOf("fast", "balanced", "saver")); set(v) = put("pace", v)
    var uiLang: String get() = str("uiLang", "km", setOf("km", "en")); set(v) = put("uiLang", v)
    /** audio usage of the Khmer voice: "assistant" or "media" */
    /**
     * Android usage of the Khmer voice. 3.4: "media" is the default (new key, so an installation of 3.3 moves to it
     * once): the voice then follows the media volume keys exactly. "assistant" (the 3.3 default) has its own volume on
     * some Samsung devices, which made the voice quiet at full media volume.
     */
    var voiceChannel: String get() = str("voiceChannel34", "media", setOf("assistant", "media")); set(v) = put("voiceChannel34", v)
    /** Khmer voice boost: "normal" | "enhanced" (+3 dB) | "strong" (+6 dB) | "maximum" (+9 dB) */
    /** 3.5: Live media engine. Standard stays the default until real-device tests say otherwise. */
    var engine: String get() = str("engine35", "standard", setOf("standard", "gemini")); set(v) = put("engine35", v)
    /** 3.7 translation style from the page: "everyday" (= Natural, default) | "formal" | "casual" | "literal" */
    var register: String get() = str("register37", "everyday", setOf("everyday", "formal", "casual", "literal")); set(v) = put("register37", v)
    /** 3.7 personal dictionary ("source = translation" lines) from the page; only matching terms are sent (core/Glossary) */
    var glossary: String get() = str("glossary37", ""); set(v) = put("glossary37", v.take(com.chandyhack.khmerlive.core.Glossary.KEEP_CHARS))
    var voiceBoost: String get() = str("voiceBoost", "normal", setOf("normal", "enhanced", "strong", "maximum")); set(v) = put("voiceBoost", v)
    /**
     * 4.2 Smart Voice Manager: the order voice providers are tried in (Settings → Voice → Compare voices), stored as
     * "azure,gemini,device". The server still decides what is available; `device` stays last unless put first.
     */
    var voiceOrder: List<String>
        get() = com.chandyhack.khmerlive.core.VoiceRouter.parseOrder(str("voiceOrder42", "azure,gemini,device"))
        set(v) = put("voiceOrder42", com.chandyhack.khmerlive.core.VoiceRouter.parseOrder(v.joinToString(",")).joinToString(","))
    /** 4.2: the Gemini preset the user chose (by listening) for "male" / "female" sentences; "" = the owner's default */
    var geminiMale: String get() = str("geminiMale42", "").takeIf { it.isEmpty() || PRESET.matches(it) } ?: ""; set(v) = put("geminiMale42", if (PRESET.matches(v)) v else "")
    var geminiFemale: String get() = str("geminiFemale42", "").takeIf { it.isEmpty() || PRESET.matches(it) } ?: ""; set(v) = put("geminiFemale42", if (PRESET.matches(v)) v else "")
    /** speaking speed in percent, 70…150 */
    var speed: Int get() = sp.getInt("speed", 100).coerceIn(70, 150); set(v) = sp.edit().putInt("speed", v).apply()
    /** Khmer voice volume in percent of the synthesised level, 20…200 */
    var volume: Int get() = sp.getInt("volume", 100).coerceIn(20, 200); set(v) = sp.edit().putInt("volume", v).apply()
    var overlay: Boolean get() = sp.getBoolean("overlay", false); set(v) = sp.edit().putBoolean("overlay", v).apply()
    var overlaySubtitle: Boolean get() = sp.getBoolean("overlaySubtitle", true); set(v) = sp.edit().putBoolean("overlaySubtitle", v).apply()
    var detectTransitions: Boolean get() = sp.getBoolean("detectTransitions", true); set(v) = sp.edit().putBoolean("detectTransitions", v).apply()
    var captureExplained: Boolean get() = sp.getBoolean("captureExplained", false); set(v) = sp.edit().putBoolean("captureExplained", v).apply()
    /** runtime permissions (3.3.2): "asked once" and "Android no longer shows its dialog", per permission name */
    fun permAsked(name: String): Boolean = sp.getBoolean("permAsked.$name", false)
    fun setPermAsked(name: String) = sp.edit().putBoolean("permAsked.$name", true).apply()
    fun permBlocked(name: String): Boolean = sp.getBoolean("permBlocked.$name", false)
    fun setPermBlocked(name: String, blocked: Boolean) = sp.edit().putBoolean("permBlocked.$name", blocked).apply()
    var notificationsAsked: Boolean get() = sp.getBoolean("notificationsAsked", false); set(v) = sp.edit().putBoolean("notificationsAsked", v).apply()
    /** recordings that are plainly music or silence are not sent (MusicGate); on by default, conservative */
    var skipMusic: Boolean get() = sp.getBoolean("skipMusic", true); set(v) = sp.edit().putBoolean("skipMusic", v).apply()
    /** headphones disconnected during a session → pause (OutputPolicy); on by default */
    var pauseOnUnplug: Boolean get() = sp.getBoolean("pauseOnUnplug", true); set(v) = sp.edit().putBoolean("pauseOnUnplug", v).apply()
    /** headphones back within 2 minutes of such a pause → continue by itself; on by default */
    var resumeOnReconnect: Boolean get() = sp.getBoolean("resumeOnReconnect", true); set(v) = sp.edit().putBoolean("resumeOnReconnect", v).apply()

    /** The web app the shell hosts (normalised by OriginGuard.normaliseBase). */
    var webUrl: String
        get() = str("webUrl", BuildConfig.DEFAULT_WEB_URL).ifBlank { BuildConfig.DEFAULT_WEB_URL }
        set(v) = put("webUrl", v.trim())

    // floating controller: position as fractions of the screen, minimised to a dot
    var overlayFx: Float get() = sp.getFloat("overlayFx", 0f); set(v) = sp.edit().putFloat("overlayFx", v).apply()
    var overlayFy: Float get() = sp.getFloat("overlayFy", 0.18f); set(v) = sp.edit().putFloat("overlayFy", v).apply()
    var overlayMini: Boolean get() = sp.getBoolean("overlayMini", false); set(v) = sp.edit().putBoolean("overlayMini", v).apply()

    // 3.9 floating subtitles (a separate window, needs "display over other apps"; off until the user turns it on)
    /** Live media output: "both" (voice and subtitles, default = 3.8 behaviour) | "voice" | "subtitles" (no voice request) */
    var liveOutput: String get() = str("liveOutput39", "both", com.chandyhack.khmerlive.core.Output.ALL); set(v) = put("liveOutput39", v)
    var subWindow: Boolean get() = sp.getBoolean("subWindow39", false); set(v) = sp.edit().putBoolean("subWindow39", v).apply()
    /** original words above the Khmer line */
    var subDual: Boolean get() = sp.getBoolean("subDual39", false); set(v) = sp.edit().putBoolean("subDual39", v).apply()
    var subSize: String get() = str("subSize39", "m", setOf("s", "m", "l", "xl")); set(v) = put("subSize39", v)
    /** background opacity in percent, 0…100 */
    var subOpacity: Int get() = sp.getInt("subOpacity39", 75).coerceIn(0, 100); set(v) = sp.edit().putInt("subOpacity39", v.coerceIn(0, 100)).apply()
    var subBg: String get() = str("subBg39", "dark", setOf("dark", "light", "none")); set(v) = put("subBg39", v)
    var subLayout: String get() = str("subLayout39", "compact", setOf("compact", "expanded")); set(v) = put("subLayout39", v)
    /** hidden for now with the controller's subtitle button (the setting stays on) */
    var subVisible: Boolean get() = sp.getBoolean("subVisible39", true); set(v) = sp.edit().putBoolean("subVisible39", v).apply()
    var subFy: Float get() = sp.getFloat("subFy39", 0.62f); set(v) = sp.edit().putFloat("subFy39", v).apply()

    // updates
    /** 3.6.1: how the last Live Media session ended, "reason|endedAtMs|seconds" (Continuity.endLine). No text, no key. */
    var lastSessionEnd: String get() = sp.getString("lastSessionEnd", "") ?: ""; set(v) = sp.edit().putString("lastSessionEnd", v).apply()
    /** 4.1.1: recent Live Media interruptions (OutageLog JSON). Causes, statuses and times only: no text, no key. */
    var outageLog: String get() = sp.getString("outageLog", "") ?: ""; set(v) = sp.edit().putString("outageLog", v).apply()
    var lastUpdateCheck: Long get() = sp.getLong("lastUpdateCheck", 0); set(v) = sp.edit().putLong("lastUpdateCheck", v).apply()
    var updateNotifiedCode: Int get() = sp.getInt("updateNotifiedCode", 0); set(v) = sp.edit().putInt("updateNotifiedCode", v).apply()
    /** when the "this is a test build — back up before switching" notice was last dismissed */
    var debugNoticeDismissedAt: Long get() = sp.getLong("debugNoticeAt", 0); set(v) = sp.edit().putLong("debugNoticeAt", v).apply()

    companion object {
        /** API base of the media service until the web app hands over its own (setSession). */
        const val DEFAULT_BASE = "https://live.chandyhack.com"
        private val PRESET = Regex("^[A-Za-z]{2,24}$")

        /** The app speaks Khmer whatever the phone's language is (or English, if chosen in the advanced area). */
        fun localized(base: Context): Context {
            val lang = Prefs(base).uiLang
            val cfg = Configuration(base.resources.configuration)
            cfg.setLocale(Locale.forLanguageTag(if (lang == "en") "en" else "km-KH"))
            return base.createConfigurationContext(cfg)
        }
    }
}

/**
 * The device token from api/auth.php, encrypted with an AES-256-GCM key that lives in the Android
 * Keystore (it cannot be read out of the phone, and is excluded from backups).
 */
class TokenStore(ctx: Context) {
    private val sp = (ctx.applicationContext ?: ctx).getSharedPreferences("secure", Context.MODE_PRIVATE)

    private fun key(): SecretKey {
        val ks = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (ks.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        val gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        gen.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build(),
        )
        return gen.generateKey()
    }

    @Synchronized
    fun get(): String? {
        cached?.let { return it }
        val raw = sp.getString("t", null) ?: return null
        return try {
            val all = Base64.decode(raw, Base64.NO_WRAP)
            val c = Cipher.getInstance(TRANSFORM)
            c.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, all, 0, 12))
            String(c.doFinal(all, 12, all.size - 12), Charsets.UTF_8).also { cached = it }
        } catch (e: Exception) {
            // key lost (e.g. after a restore): the code has to be entered again
            sp.edit().remove("t").apply(); null
        }
    }

    @Synchronized
    fun set(token: String) {
        val c = Cipher.getInstance(TRANSFORM)
        c.init(Cipher.ENCRYPT_MODE, key())
        val out = c.iv + c.doFinal(token.toByteArray(Charsets.UTF_8))
        sp.edit().putString("t", Base64.encodeToString(out, Base64.NO_WRAP)).apply()
        cached = token
    }

    @Synchronized fun clear() { cached = null; sp.edit().remove("t").apply() }

    private companion object {
        const val ALIAS = "khmerlive_device_token"
        const val TRANSFORM = "AES/GCM/NoPadding"
        @Volatile var cached: String? = null
    }
}
