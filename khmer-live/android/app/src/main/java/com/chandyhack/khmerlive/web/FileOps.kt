package com.chandyhack.khmerlive.web

import android.app.Activity
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.os.Environment
import android.print.PrintAttributes
import android.print.PrintManager
import android.provider.MediaStore
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.content.FileProvider
import com.chandyhack.khmerlive.R
import java.io.File
import java.util.Base64

/**
 * What a WebView cannot do with the web app's documents: save to Downloads, share to Telegram /
 * e-mail / Files, print. Content comes from the web app as base64; nothing is sent anywhere by the app
 * itself — sharing opens Android's chooser and the user picks the target.
 */
object FileOps {
    const val MAX_BYTES = 60 * 1024 * 1024

    fun authority(ctx: Context) = ctx.packageName + ".files"

    private fun decode(b64: String): ByteArray? = try {
        Base64.getDecoder().decode(b64.trim()).takeIf { it.size <= MAX_BYTES }
    } catch (_: IllegalArgumentException) { null }

    /** Downloads/Khmer Live/<name> through MediaStore (Android 10+: no storage permission). */
    fun save(ctx: Context, name: String, mime: String, b64: String): Boolean {
        val bytes = decode(b64) ?: return false
        val cr = ctx.contentResolver
        val values = ContentValues().apply {
            put(MediaStore.MediaColumns.DISPLAY_NAME, FileNames.safe(name, mime))
            put(MediaStore.MediaColumns.MIME_TYPE, FileNames.safeMime(mime))
            put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/Khmer Live")
            put(MediaStore.MediaColumns.IS_PENDING, 1)
        }
        val uri = try { cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values) } catch (_: Exception) { null } ?: return false
        return try {
            cr.openOutputStream(uri)?.use { it.write(bytes) } ?: throw IllegalStateException("no stream")
            cr.update(uri, ContentValues().apply { put(MediaStore.MediaColumns.IS_PENDING, 0) }, null, null)
            true
        } catch (_: Exception) { try { cr.delete(uri, null, null) } catch (_: Exception) { }; false }
    }

    /** Writes the file into cache/outgoing (shared through FileProvider, readable only by the chosen app). */
    fun prepareShare(ctx: Context, name: String, mime: String, b64: String): File? {
        val bytes = decode(b64) ?: return null
        val dir = File(ctx.cacheDir, "outgoing").apply { mkdirs() }
        cleanOutgoing(ctx, 0) // one shared file at a time
        return File(dir, FileNames.safe(name, mime)).also { it.writeBytes(bytes) }
    }

    fun shareIntent(ctx: Context, file: File, mime: String, text: String): Intent {
        val uri = FileProvider.getUriForFile(ctx, authority(ctx), file)
        val send = Intent(Intent.ACTION_SEND).apply {
            type = FileNames.safeMime(mime)
            putExtra(Intent.EXTRA_STREAM, uri)
            if (text.isNotBlank()) putExtra(Intent.EXTRA_TEXT, text)
            clipData = ClipData.newRawUri(file.name, uri)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        return Intent.createChooser(send, ctx.getString(R.string.share_title))
    }

    /** Old shared copies are removed (at start, and before the next share). */
    fun cleanOutgoing(ctx: Context, olderThanMs: Long = 3600_000L) {
        val now = System.currentTimeMillis()
        File(ctx.cacheDir, "outgoing").listFiles()?.forEach { if (now - it.lastModified() >= olderThanMs) it.delete() }
    }

    /**
     * Prints the web app's document HTML through Android's print service (A4; "Save as PDF" is offered
     * there). JavaScript is off in the print view. The caller keeps the returned WebView until printing
     * has been handed to Android (a WebView that is garbage-collected too early prints nothing).
     */
    fun print(activity: Activity, html: String, jobName: String, baseUrl: String): WebView {
        val wv = WebView(activity)
        wv.settings.javaScriptEnabled = false
        wv.settings.allowFileAccess = false
        wv.settings.allowContentAccess = false
        wv.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean = true
            private var done = false
            override fun onPageFinished(view: WebView, url: String?) {
                if (done) return
                done = true
                val pm = activity.getSystemService(PrintManager::class.java)
                val job = FileNames.safe(jobName.ifBlank { "khmer-live" }, null).substringBeforeLast('.')
                try { pm.print(job, view.createPrintDocumentAdapter(job), PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build()) } catch (_: Exception) { }
            }
        }
        wv.loadDataWithBaseURL(baseUrl, html, "text/html", "UTF-8", null)
        return wv
    }
}
