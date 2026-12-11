package com.chandyhack.khmerlive

import android.graphics.BitmapFactory
import android.util.Base64
import com.chandyhack.khmerlive.core.OcrResult
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.TextRecognizer
import com.google.mlkit.vision.text.chinese.ChineseTextRecognizerOptions
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.text.japanese.JapaneseTextRecognizerOptions
import com.google.mlkit.vision.text.korean.KoreanTextRecognizerOptions
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

/**
 * 3.8: reads text in one camera frame or picture ON THE PHONE with Google ML Kit (free, no key, nothing sent).
 * One frame at a time: a frame offered while another is being read is answered "busy" at once (the page then
 * simply waits for the next one). The picture is decoded in memory and never written anywhere.
 * Compiled, not run in the JVM tests (ML Kit needs a device); the mapping is tested in `OcrResult`.
 */
class OcrEngine {
    private val worker = Executors.newSingleThreadExecutor()
    private val busy = AtomicBoolean(false)
    private val recognizers = HashMap<String, TextRecognizer>()
    /** the script that last read something in "auto", tried first next time */
    @Volatile private var remembered: String? = null

    private fun recognizer(script: String): TextRecognizer = recognizers.getOrPut(script) {
        when (script) {
            "chinese" -> TextRecognition.getClient(ChineseTextRecognizerOptions.Builder().build())
            "japanese" -> TextRecognition.getClient(JapaneseTextRecognizerOptions.Builder().build())
            "korean" -> TextRecognition.getClient(KoreanTextRecognizerOptions.Builder().build())
            "devanagari" -> TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build())
            else -> TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
        }
    }

    /** Reads [dataUrl] and calls [done] (on the worker thread) with OcrResult JSON. */
    fun read(id: String, dataUrl: String?, script: String, done: (String) -> Unit) {
        val b64 = OcrResult.base64Of(dataUrl)
        if (b64 == null) { done(OcrResult.json(false, id, "mlkit", script, 0, 0, 0, emptyList(), "bad_image")); return }
        if (!busy.compareAndSet(false, true)) { done(OcrResult.json(false, id, "mlkit", script, 0, 0, 0, emptyList(), "busy")); return }
        worker.execute {
            val t0 = System.nanoTime()
            try {
                val bytes = Base64.decode(b64, Base64.DEFAULT)
                val bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.size)
                if (bmp == null) { done(OcrResult.json(false, id, "mlkit", script, 0, 0, 0, emptyList(), "bad_image")); return@execute }
                val image = InputImage.fromBitmap(bmp, 0)
                var used = script; var blocks = emptyList<OcrResult.Block>(); var lastError = ""
                for (s in OcrResult.plan(script, remembered)) {
                    try {
                        val text = Tasks.await(recognizer(s).process(image), 10, TimeUnit.SECONDS)
                        val found = text.textBlocks.map { b ->
                            val r = b.boundingBox
                            OcrResult.Block(b.text, b.recognizedLanguage, r?.left ?: 0, r?.top ?: 0, r?.right ?: 0, r?.bottom ?: 0, b.lines.size)
                        }
                        used = s; blocks = found; lastError = ""
                        if (OcrResult.signal(found.joinToString(" ") { it.text }) >= OcrResult.ENOUGH) { if (script !in OcrResult.SCRIPTS) remembered = s; break }
                    } catch (e: Exception) {
                        // an unbundled model that Play services has not downloaded yet, or no Play services at all
                        lastError = "model_unavailable"
                    }
                }
                val ms = (System.nanoTime() - t0) / 1_000_000
                done(OcrResult.json(lastError.isEmpty() || blocks.isNotEmpty(), id, "mlkit", used, ms, bmp.width, bmp.height, blocks, lastError))
                bmp.recycle()
            } catch (e: Exception) {
                done(OcrResult.json(false, id, "mlkit", script, 0, 0, 0, emptyList(), "failed"))
            } finally { busy.set(false) }
        }
    }

    fun close() { recognizers.values.forEach { runCatching { it.close() } }; recognizers.clear(); worker.shutdown() }
}
