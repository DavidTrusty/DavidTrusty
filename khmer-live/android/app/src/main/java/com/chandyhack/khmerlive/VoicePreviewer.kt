package com.chandyhack.khmerlive

import android.content.Context
import com.chandyhack.khmerlive.core.ApiClient
import com.chandyhack.khmerlive.core.ApiException
import com.chandyhack.khmerlive.core.AzureRefusal
import com.chandyhack.khmerlive.core.AzureTokenCache
import com.chandyhack.khmerlive.core.CancelToken
import com.chandyhack.khmerlive.core.GeminiVoiceEngine
import com.chandyhack.khmerlive.core.KhmerSpeech
import com.chandyhack.khmerlive.core.NetCause
import com.chandyhack.khmerlive.core.UsageMeter
import com.chandyhack.khmerlive.core.VoiceBoost
import com.chandyhack.khmerlive.core.VoiceEngine
import com.chandyhack.khmerlive.core.VoicePreview
import com.chandyhack.khmerlive.core.VoiceRouter
import com.chandyhack.khmerlive.core.VoiceStyle
import com.chandyhack.khmerlive.web.BridgeJson

/**
 * 4.2 bridge 9 `previewVoice`: Settings → Voice → Compare voices plays a sample through the app's OWN player (the same
 * PcmPlayer + VoiceLeveler, boost included, as Live Media), so the father hears exactly what the service would use.
 * Exactly the provider asked for: if it fails, the error is reported and no other voice plays (CLAUDE.md "a preview
 * never substitutes another voice"). The Gemini sample goes with kind "preview" (the server allows only that besides
 * Live media). Never while Live Media runs (two voices would overlap). One preview at a time; a new one stops the old.
 */
class VoicePreviewer(
    private val ctx: Context,
    private val prefs: Prefs,
    private val api: ApiClient,
    private val hasToken: () -> Boolean,
    private val emit: (String) -> Unit,
) {
    private var current: CancelToken? = null
    private var currentId = ""

    @Synchronized fun stop() {
        val c = current ?: return
        current = null
        c.cancel()
        emit(BridgeJson.voicePreview(currentId, false, "", "", "stopped"))
    }

    fun play(r: BridgeJson.PreviewRequest) {
        val cancel = CancelToken()
        synchronized(this) { current?.cancel(); current = cancel; currentId = r.id }
        Thread({ run(r, cancel) }, "kl-voice-preview").apply { isDaemon = true; start() }
    }

    private fun answer(r: BridgeJson.PreviewRequest, cancel: CancelToken, json: String) {
        synchronized(this) { if (current === cancel) current = null else if (cancel.cancelled) return }
        if (!cancel.cancelled) emit(json)
    }

    private fun run(r: BridgeJson.PreviewRequest, cancel: CancelToken) {
        fun fail(cause: String, until: Long = 0) = answer(r, cancel, BridgeJson.voicePreview(r.id, false, r.provider, "", cause, until))
        if (AppState.snapshot.running) return fail("busy")
        if (!hasToken()) return fail(NetCause.AUTH.wire)
        val meter = UsageMeter()
        var player: PcmPlayer? = null; var azure: AzureVoiceEngine? = null; var device: DeviceVoiceEngine? = null
        try {
            val info = api.session()
            if (!VoicePreview.allowed(info)) return fail("not_offered")
            if (r.provider != "device" && r.provider !in info.tts) return fail("not_offered")
            val focus = FocusController(ctx, voiceAttributes(prefs))
            val p = PcmPlayer(voiceAttributes(prefs), { prefs.volume }, { VoiceBoost.of(prefs.voiceBoost) }, { focus.headphones() }).also { player = it }
            val gender = if (r.voice == "male") "male" else "female"
            var spokenBy = ""
            val engine: VoiceEngine = when (r.provider) {
                "azure" -> AzureVoiceEngine(
                    AzureTokenCache({ api.azureToken() }, fetchAvoiding = { res -> api.azureToken(res) },
                        onRefused = { res, kind -> try { api.usage(0.0, 0, azureRefused = res to kind) } catch (_: Exception) { } }),
                    info.azureRegion, { VoicePreview.voiceName(info, gender) }, meter, p,
                ).also { azure = it; spokenBy = VoicePreview.voiceName(info, gender) }
                "gemini" -> GeminiVoiceEngine(
                    speak = { text, voice, style, rate -> api.geminiVoice(text, voice, style, rate, "preview", cancel) },
                    // an explicit preset is played as asked (the server checks it is on its list); male/female → the user's choice or the owner's
                    preset = { g -> if (r.voice != "male" && r.voice != "female") r.voice else if (g == "male") prefs.geminiMale else prefs.geminiFemale },
                    offered = info.geminiVoices, defaultGender = { gender },
                    play = { a, c -> p.play(StreamedAudio().also { s -> s.voiceKey = "gemini:" + a.voice; s.append(a.pcm, a.pcm.size); s.finish(null) }, c) },
                    onSpoken = { a -> spokenBy = "Gemini · " + a.voice.ifEmpty { "?" } },
                )
                else -> DeviceVoiceEngine(ctx, p) { prefs.volume }.also { device = it }.takeIf { it.available() }
                    ?.also { d -> spokenBy = ctx.getString(R.string.engine_device) + " · " + d.description }
                    ?: return fail("not_offered")
            }
            val data = engine.prepare(KhmerSpeech.polish(r.text).ifEmpty { r.text }, prefs.speed / 100.0, VoiceStyle.fixed(gender))
            if (cancel.cancelled) return
            focus.update(prefs.audioMode, true, true)
            try { engine.play(data, cancel) } finally { focus.release() }
            answer(r, cancel, BridgeJson.voicePreview(r.id, true, r.provider, spokenBy))
        } catch (e: Exception) {
            if (cancel.cancelled) return
            val cause = when (e) {
                is AzureRefusal -> if (e.kind == AzureRefusal.ERROR) NetCause.UNREACHABLE else NetCause.PROVIDER
                else -> NetCause.classify(e)
            }
            if (cause == NetCause.AUTH && e is ApiException && e.unauthorized) TokenStore(ctx).clear()
            fail(cause.wire, VoiceRouter.serverUntil(e, System.currentTimeMillis()) ?: 0L)
        } finally {
            azure?.close(); device?.close(); player?.release()
            // Azure characters count against the free allowance: reported like a session does (Gemini is counted by the server)
            if (hasToken()) meter.flush { rep -> api.usage(rep.listenSeconds, rep.azureChars, azureRes = rep.azureRes, voiceChars = rep.voiceChars) }
        }
    }
}
