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
import com.chandyhack.khmerlive.core.VoiceStyle
import com.chandyhack.khmerlive.core.AzureToken
import com.chandyhack.khmerlive.core.AzureRefusal
import com.chandyhack.khmerlive.core.AzureTokenCache
import com.chandyhack.khmerlive.core.CancelToken
import com.chandyhack.khmerlive.core.FocusPolicy
import com.chandyhack.khmerlive.core.LiveMetrics
import com.chandyhack.khmerlive.core.Pcm
import com.chandyhack.khmerlive.core.Ssml
import com.chandyhack.khmerlive.core.UsageMeter
import com.chandyhack.khmerlive.core.VoiceBoost
import com.chandyhack.khmerlive.core.VoiceEngine
import com.chandyhack.khmerlive.core.VoiceLeveler
import com.chandyhack.khmerlive.core.Wav
import com.microsoft.cognitiveservices.speech.AudioDataStream
import com.microsoft.cognitiveservices.speech.CancellationErrorCode
import com.microsoft.cognitiveservices.speech.Connection
import com.microsoft.cognitiveservices.speech.ResultReason
import com.microsoft.cognitiveservices.speech.SpeechConfig
import com.microsoft.cognitiveservices.speech.SpeechSynthesisCancellationDetails
import com.microsoft.cognitiveservices.speech.SpeechSynthesisOutputFormat
import com.microsoft.cognitiveservices.speech.SpeechSynthesizer
import com.microsoft.cognitiveservices.speech.StreamStatus
import com.microsoft.cognitiveservices.speech.audio.AudioConfig
import java.io.IOException
import java.util.Locale
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * How the Khmer voice is presented to Android.
 *
 * 3.4: usage MEDIA (default) with content type SPEECH. The owner's test on a Samsung device found
 * the voice too quiet at full media volume with the 3.3 default, ASSISTANT: on devices with their
 * own assistant volume that usage does not follow the media volume keys. With MEDIA the voice uses
 * exactly the volume the listener sets with the keys. This is safe for the capture because since 3.4
 * every voice is played by this app's own AudioTrack, which the capture excludes by uid; the one
 * exception (the phone's engine playing by itself, see DeviceVoiceEngine) always uses ASSISTANT.
 * Audio focus is requested with the same attributes; who is ducked is decided by the focus request
 * ("may duck"), not by the usage. The advanced setting "assistant" restores the 3.3 behaviour.
 * NOT verified on a device.
 */
fun voiceAttributes(prefs: Prefs): AudioAttributes = AudioAttributes.Builder()
    .setUsage(if (prefs.voiceChannel == "media") AudioAttributes.USAGE_MEDIA else AudioAttributes.USAGE_ASSISTANT)
    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
    .build()

/** The phone's own text-to-speech played by its own app (the 3.3 path, kept as a fallback): never capturable, never MEDIA. */
fun directDeviceAttributes(): AudioAttributes = AudioAttributes.Builder()
    .setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()

/** Audio that is still arriving (Azure streams it): the player starts with the first part instead of waiting for all of it. */
class StreamedAudio {
    /** 3.9: which synthetic voice made this audio (its loudness is measured separately); "" = unknown */
    @Volatile var voiceKey: String = ""
    private var buf = ByteArray(96_000)
    private var size = 0
    private var done = false
    @Volatile var error: String? = null
        private set

    @Synchronized fun append(b: ByteArray, n: Int) {
        if (size + n > buf.size) buf = buf.copyOf(maxOf(buf.size * 2, size + n))
        System.arraycopy(b, 0, buf, size, n); size += n
        (this as Object).notifyAll()
    }

    @Synchronized fun finish(err: String?) { done = true; error = err; (this as Object).notifyAll() }
    @Synchronized fun finished(): Boolean = done
    @Synchronized fun bytes(): Int = size
    @Synchronized fun snapshot(): ByteArray = buf.copyOf(size)

    /** Up to [max] bytes from [from]; waits for more audio; null at the end of the audio. */
    @Synchronized fun next(from: Int, max: Int): ByteArray? {
        val deadline = System.currentTimeMillis() + 15_000
        while (size <= from && !done) {
            val left = deadline - System.currentTimeMillis()
            if (left <= 0) return null
            (this as Object).wait(minOf(left, 200))
        }
        if (size <= from) return null
        return buf.copyOfRange(from, minOf(size, from + max))
    }

    @Synchronized fun awaitDone(timeoutMs: Long) {
        val deadline = System.currentTimeMillis() + timeoutMs
        while (!done) { val left = deadline - System.currentTimeMillis(); if (left <= 0) return; (this as Object).wait(left) }
    }
}

/**
 * Plays 24 kHz mono PCM16 through one AudioTrack. 3.4: the level is normalised, the listener's volume
 * and the "Khmer voice boost" are applied, and a peak limiter keeps it from clipping (VoiceLeveler).
 * The AudioTrack itself always plays at full track volume: nothing here scales the voice down.
 */
class PcmPlayer(
    attrs: AudioAttributes,
    private val volumePercent: () -> Int,
    private val boost: () -> VoiceBoost = { VoiceBoost.NORMAL },
    private val headphones: () -> Boolean = { false },
) {
    private val format = AudioFormat.Builder().setSampleRate(RATE).setEncoding(AudioFormat.ENCODING_PCM_16BIT).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
    private val track = AudioTrack.Builder()
        .setAudioAttributes(attrs).setAudioFormat(format).setTransferMode(AudioTrack.MODE_STREAM)
        .setBufferSizeInBytes(maxOf(AudioTrack.getMinBufferSize(RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT), RATE / 2))
        .build().also { try { it.setVolume(1f) } catch (_: Exception) { } }
    private val leveler = VoiceLeveler(RATE)
    private var written = 0L

    fun play(pcm: ByteArray, cancel: CancelToken) = play(StreamedAudio().also { it.append(pcm, pcm.size); it.finish(null) }, cancel)

    /** Blocks until the audio has been played or [cancel] fires. Starts as soon as the first part is there. */
    @Synchronized
    fun play(audio: StreamedAudio, cancel: CancelToken) {
        if (track.state != AudioTrack.STATE_INITIALIZED) throw IOException("audio output is not available")
        track.play()
        leveler.reset()
        leveler.useVoice(audio.voiceKey)
        // measure what has arrived before its first sample is played, so the sentence starts at the right level
        val first = audio.snapshot()
        leveler.prime(first)
        val primed = first.size
        var o = 0
        while (!cancel.cancelled) {
            val chunk = audio.next(o, CHUNK) ?: break
            val n = chunk.size and 1.inv()
            if (n <= 0) { if (audio.finished()) break else continue }
            val b = boost().effective(headphones())
            val vol = volumePercent()
            val out = leveler.process(chunk, n, vol / 100.0, b.db, learn = o >= primed)
            o += n
            LiveMetrics.volumePercent = vol; LiveMetrics.boostDb = b.db; LiveMetrics.normDb = leveler.normDb; LiveMetrics.limiterDb = leveler.reductionDb
            write(out)
        }
        if (!cancel.cancelled) write(leveler.flush(volumePercent() / 100.0, boost().effective(headphones()).db))
        // wait for the last samples to leave the buffer, so the next sentence never overlaps this one
        val deadline = System.currentTimeMillis() + 3000
        while (!cancel.cancelled && (track.playbackHeadPosition.toLong() and 0xffffffffL) < written && System.currentTimeMillis() < deadline) Thread.sleep(20)
        if (cancel.cancelled) { track.pause(); track.flush(); written = 0; leveler.reset() }
        AppState.voiceLevel = 0f
    }

    private fun write(out: ByteArray) {
        if (out.isEmpty()) return
        AppState.voiceLevel = Pcm.rms(out).toFloat() // the floating waveform shows the real Khmer voice level
        var w = 0
        while (w < out.size) {
            val r = track.write(out, w, out.size - w)
            if (r < 0) throw IOException("audio output error $r")
            if (r == 0) break
            w += r; written += r / 2
        }
    }

    fun release() { try { track.pause(); track.flush() } catch (_: Exception) { }; track.release() }

    private companion object { const val RATE = 24000; const val CHUNK = RATE / 10 * 2 /* 100 ms */ }
}

/**
 * Azure neural Khmer voice through the official Speech SDK. The app never holds the Azure key: it
 * asks api/token.php for a 10-minute authorization token (reused for 8 minutes). When the free
 * monthly characters are spent the server refuses the token (HTTP 402) and the chain moves on.
 *
 * 3.4: the audio is streamed (StartSpeakingSsml + AudioDataStream): [prepare] returns when the first
 * 100 ms have arrived and the rest is read while the sentence is already playing. The connection can
 * be opened before the first sentence ([warmUp]).
 */
class AzureVoiceEngine(
    private val tokens: AzureTokenCache,
    private val fallbackRegion: String,
    private val voiceName: () -> String,
    private val meter: UsageMeter,
    private val player: PcmPlayer,
    /** 3.6: the voice name for "male" / "female" when a sentence carries its own voice (Smart Dubbing) */
    private val voiceFor: ((String) -> String)? = null,
) : VoiceEngine {
    override val name = "azure"
    private var synth: SpeechSynthesizer? = null
    private var config: SpeechConfig? = null
    private var connection: Connection? = null
    private var tokenInUse: AzureToken? = null
    private var previous: StreamedAudio? = null

    /** Opens the connection to the voice service before it is needed. Costs no characters. Failures are ignored here: [prepare] reports them. */
    @Synchronized
    fun warmUp() {
        try {
            val s = synthesizer(tokens.get())
            if (connection == null) connection = Connection.fromSpeechSynthesizer(s).also { it.openConnection(true) }
        } catch (_: Throwable) { }
    }

    override fun prepare(text: String, rate: Double): Any = prepare(text, rate, null)

    private fun voiceOf(style: VoiceStyle?): String = style?.let { s -> voiceFor?.invoke(s.gender) } ?: voiceName()

    /**
     * 4.2: the sentence on the current resource; when Azure refuses it (quota / rate / auth / connection), the refusal is
     * reported, the token dropped and one of another resource asked for (`avoid`), and the SAME sentence tried once more
     * (AzureRefusal.withRetry). A refusal of token.php itself (402 / 429 / 503) is thrown: the router then moves on.
     */
    @Synchronized
    override fun prepare(text: String, rate: Double, style: VoiceStyle?): Any {
        previous?.awaitDone(10_000) // one synthesis at a time on this synthesizer
        return AzureRefusal.withRetry(tokens) { tok -> speakOnce(tok, text, rate, style) }
    }

    override fun cacheKey(text: String, rate: Double, style: VoiceStyle?): String {
        val pitch = if (voiceFor != null) style?.pitchPct ?: 0 else 0
        val expr = if (voiceFor != null) style?.expr ?: "" else ""
        return com.chandyhack.khmerlive.core.VoiceCache.key(name, voiceOf(style), rate, "$pitch/$expr", text)
    }
    override fun reusable(prepared: Any): Boolean = prepared is StreamedAudio && prepared.error == null && prepared.bytes() > 0
    override fun sizeBytes(prepared: Any): Int = (prepared as? StreamedAudio)?.bytes() ?: 0

    private fun speakOnce(tok: AzureToken, text: String, rate: Double, style: VoiceStyle?): StreamedAudio {
        val voice = voiceOf(style)
        val pitch = if (voiceFor != null) style?.pitchPct ?: 0 else 0
        val result = try { synthesizer(tok).StartSpeakingSsml(Ssml.khmer(text, voice, rate, pitch, if (voiceFor != null) style?.expr ?: "" else "")) } catch (e: Throwable) {
            // includes a native library that could not be loaded on this device
            reset(); LiveMetrics.lastVoiceError = "azure: ${e.javaClass.simpleName}"; throw IOException("Azure voice: ${e.javaClass.simpleName} ${e.message}")
        }
        var stream: AudioDataStream? = null
        try {
            if (result.reason == ResultReason.Canceled) throw cancelled(SpeechSynthesisCancellationDetails.fromResult(result))
            val st = AudioDataStream.fromResult(result)
            stream = st
            val chunk = ByteArray(FIRST)
            val n = st.readData(chunk).toInt() // returns with the first audio
            if (n <= 0) {
                if (st.status == StreamStatus.Canceled) throw cancelled(SpeechSynthesisCancellationDetails.fromStream(st))
                throw IOException("empty audio")
            }
            val audio = StreamedAudio()
            audio.append(chunk, n)
            audio.voiceKey = voice
            meter.addAzureChars(text.length, tok.res)
            LiveMetrics.azureRes = tok.resName.ifEmpty { tok.res }
            LiveMetrics.voiceName = voice + if (pitch != 0) " (same voice, pitch ${if (pitch > 0) "+" else ""}$pitch %)" else ""
            previous = audio
            val reader = Thread({
                var err: String? = null
                try {
                    val buf = ByteArray(REST)
                    while (true) { val k = st.readData(buf).toInt(); if (k <= 0) break; audio.append(buf, k) }
                    if (st.status == StreamStatus.Canceled) err = "cancelled"
                } catch (e: Throwable) { err = e.javaClass.simpleName } finally {
                    if (err != null) LiveMetrics.lastVoiceError = "azure stream: $err"
                    audio.finish(err)
                    try { st.close() } catch (_: Throwable) { }
                    try { result.close() } catch (_: Throwable) { }
                }
            }, "kl-azure-read")
            reader.isDaemon = true; reader.start()
            return audio
        } catch (e: Throwable) {
            try { stream?.close() } catch (_: Throwable) { }
            try { result.close() } catch (_: Throwable) { }
            if (e is IOException) throw e
            reset(); LiveMetrics.lastVoiceError = "azure: ${e.javaClass.simpleName}"; throw IOException("Azure voice: ${e.javaClass.simpleName} ${e.message}")
        }
    }

    private fun cancelled(d: SpeechSynthesisCancellationDetails): IOException {
        val code = d.errorCode
        val detail = d.errorDetails ?: ""
        d.close()
        if (code == CancellationErrorCode.AuthenticationFailure || code == CancellationErrorCode.Forbidden) tokens.invalidate()
        if (code == CancellationErrorCode.ConnectionFailure || code == CancellationErrorCode.ServiceTimeout) reset()
        LiveMetrics.lastVoiceError = "azure: $code" // the code only: the detail text can hold addresses
        // 4.2: a refusal by the resource (quota / rate / auth / connection): reported, and another resource tried once
        AzureRefusal.kindOf(code.name, detail)?.let { kind -> return AzureRefusal(kind, code.name) }
        return IOException("Azure voice: $code $detail")
    }

    private fun synthesizer(tok: AzureToken): SpeechSynthesizer {
        // 4.2: another resource may live in another region: a new synthesizer for it
        if (synth != null && tokenInUse != null && tok.region.ifEmpty { fallbackRegion } != tokenInUse!!.region.ifEmpty { fallbackRegion }) reset()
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
        try { connection?.close() } catch (_: Throwable) { }
        try { synth?.close(); config?.close() } catch (_: Throwable) { }
        synth = null; config = null; tokenInUse = null; connection = null
    }

    override fun play(prepared: Any, cancel: CancelToken) = player.play(prepared as StreamedAudio, cancel)

    /** 24 kHz mono PCM16: 48 bytes per millisecond. Known only when the whole sentence has arrived. */
    override fun durationMs(prepared: Any): Long? = (prepared as? StreamedAudio)?.takeIf { it.finished() }?.let { it.bytes() / 48L }

    @Synchronized fun close() { previous?.awaitDone(500); reset() }

    private companion object { const val FIRST = 4800 /* 100 ms */; const val REST = 9600 }
}

/**
 * The phone's own text-to-speech, if it has a Khmer voice. Free and unlimited, less natural.
 *
 * 3.4: the sentence is synthesised to a temporary file and played by this app's own player, so it
 * gets the same normalisation, boost and limiter as the natural voice, follows the media volume and
 * is excluded from the capture (own uid). The file holds only the synthetic voice and is deleted at
 * once. If the engine cannot write a file, the old path is used: the engine's own app plays it
 * (ASSISTANT usage, its own level — the app says so in Diagnostics).
 */
class DeviceVoiceEngine(ctx: Context, private val player: PcmPlayer?, private val volumePercent: () -> Int) : VoiceEngine {
    override val name = "device"
    private val cache = ctx.applicationContext.cacheDir
    private val ready = CountDownLatch(1)
    @Volatile private var ok = false
    private val waiting = java.util.concurrent.ConcurrentHashMap<String, CountDownLatch>()
    private val failed = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()
    @Volatile private var fileFailures = 0
    private lateinit var tts: TextToSpeech
    /** engine package and voice, for Diagnostics */
    @Volatile var description = ""
        private set

    init {
        tts = TextToSpeech(ctx.applicationContext) { status ->
            try {
                // on failure the callback can arrive before the constructor returned: only touch tts on success
                if (status == TextToSpeech.SUCCESS) {
                    val t = tts
                    val km = Locale.forLanguageTag("km-KH")
                    if (t.isLanguageAvailable(km) >= TextToSpeech.LANG_AVAILABLE && t.setLanguage(km) >= TextToSpeech.LANG_AVAILABLE) {
                        t.setAudioAttributes(directDeviceAttributes())
                        // the best Khmer voice the engine has installed (it may default to a compact one)
                        try {
                            t.voices?.filter { it.locale.language == "km" && it.features?.contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED) != true }
                                ?.sortedWith(compareByDescending<android.speech.tts.Voice> { it.quality }.thenBy { it.isNetworkConnectionRequired })
                                ?.firstOrNull()?.let { t.voice = it }
                        } catch (_: Exception) { }
                        t.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                            override fun onStart(id: String?) {}
                            override fun onDone(id: String?) { finish(id, false) }
                            @Deprecated("Deprecated in Java") @Suppress("OVERRIDE_DEPRECATION") override fun onError(id: String?) { finish(id, true) }
                            override fun onError(id: String?, code: Int) { finish(id, true) }
                            override fun onStop(id: String?, interrupted: Boolean) { finish(id, true) }
                        })
                        description = try { (t.defaultEngine ?: "?") + " / " + (t.voice?.name ?: "km") } catch (_: Exception) { "?" }
                        ok = true
                    }
                }
            } catch (_: Exception) { } finally { ready.countDown() }
        }
    }

    private fun finish(id: String?, error: Boolean) {
        if (id == null) return
        if (error) failed.add(id)
        waiting[id]?.countDown()
    }

    /** True when the phone has a Khmer voice (waits a few seconds for the engine to start). */
    fun available(): Boolean { ready.await(5, TimeUnit.SECONDS); return ok }

    override fun prepare(text: String, rate: Double): Any {
        if (!available()) throw IOException("no Khmer voice on this device")
        if (player != null && fileFailures < 2) {
            try {
                val pcm = toPcm(text, rate)
                fileFailures = 0; LiveMetrics.deviceDirect = false
                return pcm
            } catch (e: Exception) { fileFailures++; LiveMetrics.lastVoiceError = "device file: ${e.javaClass.simpleName}" }
        }
        // 3.5.1: the phone's engine plays this sentence itself: no boost, normalisation or limiter was applied, and none is reported
        LiveMetrics.deviceDirect = true; LiveMetrics.boostDb = 0.0; LiveMetrics.normDb = 0.0; LiveMetrics.limiterDb = 0.0
        return text to rate
    }

    private fun toPcm(text: String, rate: Double): ByteArray {
        val id = "klf" + System.nanoTime()
        val file = java.io.File(cache, "$id.wav")
        val done = CountDownLatch(1)
        waiting[id] = done
        try {
            tts.setSpeechRate(rate.toFloat())
            if (tts.synthesizeToFile(text, Bundle(), file, id) != TextToSpeech.SUCCESS) throw IOException("refused")
            if (!done.await(6000 + text.length * 60L, TimeUnit.MILLISECONDS)) { tts.stop(); throw IOException("timeout") }
            if (failed.remove(id)) throw IOException("engine error")
            val pcm = Wav.toMono16(Wav.parse(file.readBytes()), 24000)
            if (pcm.size < 2400) throw IOException("empty audio")
            return pcm
        } finally { waiting.remove(id); failed.remove(id); try { file.delete() } catch (_: Exception) { } }
    }

    override fun durationMs(prepared: Any): Long? = (prepared as? ByteArray)?.let { it.size / 48L }

    override fun play(prepared: Any, cancel: CancelToken) {
        if (prepared is ByteArray) { (player ?: throw IOException("no player")).play(prepared, cancel); return }
        @Suppress("UNCHECKED_CAST") val p = prepared as Pair<String, Double>
        val id = "kl" + System.nanoTime()
        val done = CountDownLatch(1)
        waiting[id] = done
        tts.setSpeechRate(p.second.toFloat())
        val params = Bundle().apply { putFloat(TextToSpeech.Engine.KEY_PARAM_VOLUME, (volumePercent() / 100f).coerceIn(0f, 1f)) }
        if (tts.speak(p.first, TextToSpeech.QUEUE_FLUSH, params, id) != TextToSpeech.SUCCESS) { waiting.remove(id); throw IOException("device voice refused") }
        // the phone's TTS plays from another app: its level cannot be measured here (-1 = "speaking, level unknown")
        AppState.voiceLevel = -1f
        val deadline = System.currentTimeMillis() + 20_000 + p.first.length * 200L
        try {
            while (!done.await(100, TimeUnit.MILLISECONDS)) {
                if (cancel.cancelled || System.currentTimeMillis() > deadline) { tts.stop(); break }
            }
        } finally { AppState.voiceLevel = 0f; waiting.remove(id); failed.remove(id) }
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

    /** Where the sound goes now, for Diagnostics: "bluetooth" | "wired" | "usb" | "hearing_aid" | "speaker". */
    fun route(): String {
        val t = outputTypes()
        return when {
            t.any { it == AudioDeviceInfo.TYPE_BLUETOOTH_A2DP || it == AudioDeviceInfo.TYPE_BLE_HEADSET } -> "bluetooth"
            t.any { it == AudioDeviceInfo.TYPE_WIRED_HEADPHONES || it == AudioDeviceInfo.TYPE_WIRED_HEADSET } -> "wired"
            t.any { it == AudioDeviceInfo.TYPE_USB_HEADSET } -> "usb"
            t.any { it == AudioDeviceInfo.TYPE_HEARING_AID } -> "hearing_aid"
            else -> "speaker"
        }
    }

    /** Media volume as "step/max", for Diagnostics. */
    fun mediaVolume(): String = try { "${am.getStreamVolume(AudioManager.STREAM_MUSIC)}/${am.getStreamMaxVolume(AudioManager.STREAM_MUSIC)}" } catch (_: Exception) { "" }
    fun inCall(): Boolean = am.mode == AudioManager.MODE_IN_CALL || am.mode == AudioManager.MODE_IN_COMMUNICATION || am.mode == AudioManager.MODE_RINGTONE
}
