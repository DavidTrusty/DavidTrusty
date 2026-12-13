package com.chandyhack.chandydocument

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import org.json.JSONArray
import org.json.JSONObject
import java.util.Locale

/**
 * Read aloud with the device's own text-to-speech engine (for Khmer: Google "Speech Recognition & Synthesis" with
 * the Khmer voice installed, or Samsung TTS if it offers one). No paid speech service is used. Audio follows the
 * normal media route, so Bluetooth headphones and speakers work as for any app.
 */
class Speech(ctx: Context, private val emit: (String) -> Unit) {
    private val app = ctx.applicationContext
    private var tts: TextToSpeech? = null
    private var ready = false
    private var pendingVoices = false

    init {
        tts = TextToSpeech(app) { status ->
            ready = status == TextToSpeech.SUCCESS
            if (ready) {
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(id: String) = emit(event(id, "start"))
                    override fun onDone(id: String) = emit(event(id, "end"))
                    @Deprecated("Deprecated in Java")
                    override fun onError(id: String) = emit(event(id, "error"))
                    override fun onError(id: String, errorCode: Int) = emit(event(id, "error"))
                    override fun onStop(id: String, interrupted: Boolean) { /* the page asked to stop: nothing to report */ }
                })
            }
            if (pendingVoices) sendVoices()
        }
    }

    private fun event(uid: String, ev: String) = JSONObject().put("type", "ttsEvent").put("uid", uid).put("ev", ev).toString()

    fun handle(m: JSONObject, openSettings: (Intent) -> Unit) {
        when (m.optString("op")) {
            "voices" -> if (ready) sendVoices() else pendingVoices = true
            "speak" -> speak(m)
            "stop" -> tts?.stop()
            "settings" -> openSettings(Intent("com.android.settings.TTS_SETTINGS").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        }
    }

    private fun sendVoices() {
        val list = JSONArray()
        val t = tts ?: return
        val def = try { t.defaultVoice?.name } catch (_: Exception) { null }
        try {
            for (v in t.voices ?: emptySet()) {
                if (v.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) == true) continue
                list.put(JSONObject().put("name", v.name).put("lang", v.locale.toLanguageTag()).put("local", !v.isNetworkConnectionRequired).put("default", v.name == def))
            }
        } catch (_: Exception) { /* engine without a voice list */ }
        emit(JSONObject().put("type", "ttsVoices").put("voices", list).toString())
    }

    private fun speak(m: JSONObject) {
        val t = tts ?: return
        val uid = m.optString("uid").take(40)
        if (!ready) { emit(event(uid, "error")); return }
        val name = m.optString("voice")
        val voice = try { t.voices?.firstOrNull { it.name == name } } catch (_: Exception) { null }
        if (voice != null) t.voice = voice
        else m.optString("lang").takeIf { it.isNotEmpty() }?.let { t.language = Locale.forLanguageTag(it) }
        t.setSpeechRate(Protocol.rate(m.optDouble("rate", 1.0)))
        val text = m.optString("text").take(TextToSpeech.getMaxSpeechInputLength() - 1)
        t.speak(text, TextToSpeech.QUEUE_FLUSH, Bundle(), uid)
    }

    fun stop() { tts?.stop() }
    fun shutdown() { tts?.stop(); tts?.shutdown(); tts = null }
}
