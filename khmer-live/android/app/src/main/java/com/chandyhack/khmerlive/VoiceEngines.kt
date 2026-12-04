package com.chandyhack.khmerlive

import android.content.Context
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioFormat
import android.media.AudioManager
import android.media.AudioTrack
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import com.chandyhack.khmerlive.core.AzureToken
import com.chandyhack.khmerlive.core.AzureTokenCache
import com.chandyhack.khmerlive.core.CancelToken
import com.chandyhack.khmerlive.core.FocusPolicy
import com.chandyhack.khmerlive.core.Pcm
import com.chandyhack.khmerlive.core.Ssml
import com.chandyhack.khmerlive.core.UsageMeter
import com.chandyhack.khmerlive.core.VoiceEngine
import com.microsoft.cognitiveservices.speech.CancellationErrorCode
import com.microsoft.cognitiveservices.speech.ResultReason
import com.microsoft.cognitiveservices.speech.SpeechConfig
import com.microsoft.cognitiveservices.speech.SpeechSynthesisCancellationDetails
import com.microsoft.cognitiveservices.speech.SpeechSynthesisOutputFormat
import com.microsoft.cognitiveservices.speech.SpeechSynthesizer
import com.microsoft.cognitiveservices.speech.audio.AudioConfig
import java.io.IOException
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * How the Khmer voice is presented to Android.
 *
 * Usage ASSISTANT (default) with content type SPEECH. Reasons:
 *  - in AOSP it follows the media route and the media volume, so Bluetooth stays in A2DP (no
 *    call/communication mode is ever requested);
 *  - playback capture can only match MEDIA, GAME and UNKNOWN, so the Khmer voice can never come
 *    back in through our own capture. For this app's own AudioTrack the uid exclusion already
 *    guarantees that, but the phone's text-to-speech engine plays from ANOTHER app's uid — there
 *    the usage is the only thing that keeps it out;
 *  - it is the natural usage for holding "may duck" audio focus over a video.
 * The advanced setting "media" exists in case a device (Samsung has its own assistant volume on
 * some models) gives ASSISTANT a separate or silent volume. NOT verified on a device.
 */
fun voiceAttributes(prefs: Prefs): AudioAttributes = AudioAttributes.Builder()
    .setUsage(if (prefs.voiceChannel == "media") AudioAttributes.USAGE_MEDIA else AudioAttributes.USAGE_ASSISTANT)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
    .build()

/** Plays 24 kHz mono PCM16 through one AudioTrack, with the app's own volume (gain) applied. */
class PcmPlayer(attrs: AudioAttributes, private val volumePercent: () -> Int) {
    private val format = AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
    private val track = AudioTrack.Builder()
        .setAudioAttributes(attrs).setAudioFormat(format).setTransferMode(AudioTrack.MODE_STREAM)
        .setBufferSizeInBytes(maxOf(AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), RATE / 2))
        .build()
    private var written = 0L

    /** Blocks until the audio has been played or [cancel] fires. */
    @Synchronized
    fun play(pcm: ByteArray, cancel: CancelToken) {
        if (track.state != AudioTrack.STATE_INITIALIZED) throw IOException("audio output is not available")
        track.play()
        val chunk = ByteArray(RATE / 10 * 2) // 100 ms
        var o = 0
        while (o < pcm.size && !cancel.cancelled) {
            val n = minOf(chunk.size, pcm.size - o) and 1.inv()
            if (n <= 0) break
            System.arraycopy(pcm, o, chunk, 0, n)
            Pcm.applyGain(chunk, n, volumePercent() / 100.0)
            AppState.voiceLevel = Pcm.rms(chunk, 0, n).toFloat() // the floating waveform shows the real Khmer voice level
            val w = track.write(chunk, 0, n)
            if (w < 0) throw IOException("audio output error $w")
            o += w; written += w / 2
        }
        // wait for the last samples to leave the buffer, so the next sentence never overlaps this one
        val deadline = System.currentTimeMillis() + 3000
        while (!cancel.cancelled && (track.playbackHeadPosition.toLong() and 0xffffffffL) < written && System.currentTimeMillis() < deadline) Thread.sleep(20)
        if (cancel.cancelled) { track.pause(); track.flush(); written = 0 }
        AppState.voiceLevel = 0f
    }

    fun release() { try { track.pause(); track.flush() } catch (_: Exception) { }; track.release() }

    private companion object { const val RATE = 24000 }
}

/**
 * Azure neural Khmer voice through the official Speech SDK. The app never holds the Azure key: it
 * asks api/token.php for a 10-minute authorization token (reused for 8 minutes). When the free
 * monthly characters are spent the server refuses the token (HTTP 402) and the chain moves on.
 */
class AzureVoiceEngine(
    private val tokens: AzureTokenCache,
    private val fallbackRegion: String,
    private val voiceName: () -> String,
    private val meter: UsageMeter,
    private val player: PcmPlayer,
) : VoiceEngine {
    override val name = "azure"
    private var synth: SpeechSynthesizer? = null
    private var config: SpeechConfig? = null
    private var tokenInUse: AzureToken? = null

    @Synchronized
    override fun prepare(text: String, rate: Double): Any {
        val tok = tokens.get() // ApiException(402 free_exhausted) ends this engine for the session
        val result = try { synthesizer(tok).SpeakSsml(Ssml.khmer(text, voiceName(), rate)) } catch (e: Throwable) {
            // includes a native library that could not be loaded on this device
            reset(); throw IOException("Azure voice: ${e.javaClass.simpleName} ${e.message}")
        }
        try {
            if (result.reason == ResultReason.SynthesizingAudioCompleted) {
                val audio = result.audioData
                if (audio == null || audio.isEmpty()) throw IOException("empty audio")
                meter.addAzureChars(text.length)
                return audio
            }
            val d = SpeechSynthesisCancellationDetails.fromResult(result)
            val code = d.errorCode
            val detail = d.errorDetails ?: ""
            d.close()
            if (code == CancellationErrorCode.AuthenticationFailure || code == CancellationErrorCode.Forbidden) tokens.invalidate()
            if (code == CancellationErrorCode.ConnectionFailure || code == CancellationErrorCode.ServiceTimeout) reset()
            throw IOException("Azure voice: $code $detail")
        } finally { result.close() }
    }

    private fun synthesizer(tok: AzureToken): SpeechSynthesizer {
        synth?.let { s ->
            if (tok !== tokenInUse) { s.authorizationToken = tok.token; tokenInUse = tok }
            return s
        }
        val cfg = SpeechConfig.fromAuthorizationToken(tok.token, tok.region.ifEmpty { fallbackRegion })
        cfg.setSpeechSynthesisOutputFormat(SpeechSynthesisOutputFormat.Raw24Khz16BitMonoPcm)
        // no AudioConfig: the SDK only returns the audio; this app plays it itself (own volume, own audio focus)
        val s = SpeechSynthesizer(cfg, null as AudioConfig?)
        config = cfg; synth = s; tokenInUse = tok
        return s
    }

    private fun reset() {
        try { synth?.close(); config?.close() } catch (_: Exception) { }
        synth = null; config = null; tokenInUse = null
    }

    override fun play(prepared: Any, cancel: CancelToken) = player.play(prepared as ByteArray, cancel)

    /** 24 kHz mono PCM16: 48 bytes per millisecond. */
    override fun durationMs(prepared: Any): Long? = (prepared as? ByteArray)?.let { it.size / 48L }

    @Synchronized fun close() = reset()
}

/** The phone's own text-to-speech, if it has a Khmer voice. Free and unlimited, less natural. */
class DeviceVoiceEngine(ctx: Context, private val attrs: AudioAttributes, private val volumePercent: () -> Int) : VoiceEngine {
    override val name = "device"
    private val ready = CountDownLatch(1)
    @Volatile private var ok = false
    @Volatile private var current: CountDownLatch? = null
    private lateinit var tts: TextToSpeech

    init {
        tts = TextToSpeech(ctx.applicationContext) { status ->
            try {
                // on failure the callback can arrive before the constructor returned: only touch tts on success
                if (status == TextToSpeech.SUCCESS) {
                    val t = tts
                    val km = Locale.forLanguageTag("km-KH")
                    if (t.isLanguageAvailable(km) >= TextToSpeech.LANG_AVAILABLE && t.setLanguage(km) >= TextToSpeech.LANG_AVAILABLE) {
                        t.setAudioAttributes(attrs)
                        t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                            override fun onStart(id: String?) {}
                            override fun onDone(id: String?) { current?.countDown() }
                            @Deprecated("Deprecated in Java") @Suppress("OVERRIDE_DEPRECATION") override fun onError(id: String?) { current?.countDown() }
                            override fun onError(id: String?, code: Int) { current?.countDown() }
                            override fun onStop(id: String?, interrupted: Boolean) { current?.countDown() }
                        })
                        ok = true
                    }
                }
            } catch (_: Exception) { } finally { ready.countDown() }
        }
    }

    /** True when the phone has a Khmer voice (waits a few seconds for the engine to start). */
    fun available(): Boolean { ready.await(5, TimeUnit.SECONDS); return ok }

    override fun prepare(text: String, rate: Double): Any {
        if (!available()) throw IOException("no Khmer voice on this device")
        return text to rate
    }

    override fun play(prepared: Any, cancel: CancelToken) {
        @Suppress("UNCHECKED_CAST") val p = prepared as Pair<String, Double>
        val done = CountDownLatch(1)
        current = done
        tts.setSpeechRate(p.second.toFloat())
        val params = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, (volumePercent() / 100f).coerceIn(0f, 1f)) }
        if (tts.speak(p.first, TextToSpeech.QUEUE_FLUSH, params, "kl" + System.nanoTime()) != TextToSpeech.SUCCESS) throw IOException("device voice refused")
        // the phone's TTS plays from another app: its level cannot be measured here (-1 = "speaking, level unknown")
        AppState.voiceLevel = -1f
        val deadline = System.currentTimeMillis() + 20_000 + p.first.length * 200L
        try {
            while (!done.await(100, TimeUnit.MILLISECONDS)) {
                if (cancel.cancelled || System.currentTimeMillis() > deadline) { tts.stop(); break }
            }
        } finally { AppState.voiceLevel = 0f }
    }

    fun close() { try { tts.stop(); tts.shutdown() } catch (_: Exception) { } }
}

/**
 * Audio focus for the three audio modes. The only official way to make another app quieter is to
 * hold "transient, may duck" focus: well-behaved players lower their own volume (or Android does
 * it for them) while it is held. Nothing here can mute another app, and an app may ignore the
 * request or pause instead.
 *   priority: focus held while the Khmer voice is speaking;
 *   mixed:    no focus request at all;
 *   only:     focus held for the whole time the translation is running.
 */
class FocusController(
    ctx: Context,
    attrs: AudioAttributes,
    private val policy: FocusPolicy = FocusPolicy { false },
    private val onAction: (FocusPolicy.Action) -> Unit = {},
) {
    private val am = ctx.getSystemService(Context.AUDIO_SERVICE) as AudioManager
    private val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(attrs).setWillPauseWhenDucked(false)
        .setOnAudioFocusChangeListener({ change -> onFocusChange(change) }, Handler(Looper.getMainLooper()))
        .build()
    @Volatile private var held = false

    private fun onFocusChange(change: Int) {
        val c = when (change) {
            AudioManager.AUDIOFOCUS_GAIN, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK -> FocusPolicy.Change.GAIN
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> FocusPolicy.Change.LOSS_TRANSIENT
            AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> FocusPolicy.Change.LOSS_TRANSIENT_CAN_DUCK
            AudioManager.AUDIOFOCUS_LOSS -> FocusPolicy.Change.LOSS
            else -> return
        }
        if (c == FocusPolicy.Change.LOSS) {
            // lost for good: give the request back (Android keeps the listener registered until then)
            synchronized(this) { try { am.abandonAudioFocusRequest(request) } catch (_: Exception) { }; held = false }
        }
        policy.on(c).forEach(onAction)
    }

    @Synchronized
    fun update(mode: String, active: Boolean, speaking: Boolean) {
        // while the voice is held for another app, keep the request: Android gives focus back with GAIN
        val want = when (mode) { "mixed" -> false; "only" -> active; else -> active && (speaking || policy.voiceHeld()) }
        if (want && !held) held = am.requestAudioFocus(request) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED
        else if (!want && held) abandon()
    }

    /** Session end: focus is always given back, whatever state it is believed to be in. */
    @Synchronized
    fun release() = abandon()

    private fun abandon() {
        try { am.abandonAudioFocusRequest(request) } catch (_: Exception) { }
        held = false
        policy.onAbandoned().forEach(onAction)
    }

    /** True when sound goes to headphones (wired, Bluetooth, USB, hearing aid) rather than the phone's speaker. */
    fun headphones(): Boolean = am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).any {
        it.type in setOf(
            AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_WIRED_HEADPHONES, AudioDeviceInfo.TYPE_WIRED_HEADSET,
            AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_BLE_HEADSET, AudioDeviceInfo.TYPE_HEARING_AID,
        )
    }

    /** Types of the output devices connected now (for OutputPolicy). */
    fun outputTypes(): List<Int> = try { am.getDevices(AudioManager.GET_DEVICES_OUTPUTS).map { it.type } } catch (_: Exception) { emptyList() }

    fun mediaActive(): Boolean = am.isMusicActive
    fun inCall(): Boolean = am.mode == AudioManager.MODE_IN_CALL || am.mode == AudioManager.MODE_IN_COMMUNICATION || am.mode == AudioManager.MODE_RINGTONE
}
