package com.chandyhack.khmerlive.web

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns

/**
 * Turns an ACTION_SEND / ACTION_SEND_MULTIPLE intent (a screenshot, a Telegram voice message, some
 * text) into items of the [ShareStore]. Only what was shared is read: content:// streams named in
 * the intent, never file:// paths, never this app's own provider (which would let another app make
 * us read our own private files), and only image / audio / plain-text types.
 * Runs on a worker thread (copies can be large).
 */
class ShareIntake(private val ctx: Context, private val store: ShareStore) {
    enum class Problem { TOO_LARGE, UNSUPPORTED, UNREADABLE }
    data class Result(val items: List<ShareStore.Item>, val problems: List<Problem>)

    fun isShare(intent: Intent?): Boolean = intent?.action == Intent.ACTION_SEND || intent?.action == Intent.ACTION_SEND_MULTIPLE

    fun ingest(intent: Intent): Result {
        val items = ArrayList<ShareStore.Item>()
        val problems = ArrayList<Problem>()
        val uris = streams(intent)
        if (uris.isEmpty()) {
            val text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString()
            if (!text.isNullOrBlank() && (intent.type ?: "text/plain").startsWith("text/")) {
                try { items.add(store.add("text", intent.getStringExtra(Intent.EXTRA_SUBJECT) ?: "", "text/plain", text.toByteArray(Charsets.UTF_8).inputStream())) }
                catch (_: ShareStore.TooLarge) { problems.add(Problem.TOO_LARGE) }
            } else problems.add(Problem.UNSUPPORTED)
            return Result(items, problems)
        }
        for (uri in uris.take(10)) {
            if (uri.scheme != ContentResolver.SCHEME_CONTENT || uri.authority == FileOps.authority(ctx)) { problems.add(Problem.UNSUPPORTED); continue }
            val mime = try { ctx.contentResolver.getType(uri) } catch (_: Exception) { null } ?: intent.type
            val type = ShareStore.typeOf(mime)
            if (type == null) { problems.add(Problem.UNSUPPORTED); continue }
            var name: String? = null
            var size = -1L
            try {
                ctx.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                    if (c.moveToFirst()) {
                        val ni = c.getColumnIndex(OpenableColumns.DISPLAY_NAME); val si = c.getColumnIndex(OpenableColumns.SIZE)
                        if (ni >= 0 && !c.isNull(ni)) name = c.getString(ni)
                        if (si >= 0 && !c.isNull(si)) size = c.getLong(si)
                    }
                }
            } catch (_: Exception) { }
            try {
                val input = ctx.contentResolver.openInputStream(uri) ?: throw java.io.IOException("no stream")
                input.use { items.add(store.add(type, name ?: uri.lastPathSegment ?: "", mime ?: "", it, size)) }
            } catch (_: ShareStore.TooLarge) { problems.add(Problem.TOO_LARGE) }
            catch (_: Exception) { problems.add(Problem.UNREADABLE) }
        }
        return Result(items, problems)
    }

    @Suppress("DEPRECATION")
    private fun streams(intent: Intent): List<Uri> {
        val out = LinkedHashSet<Uri>()
        if (intent.action == Intent.ACTION_SEND) {
            (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableExtra(Intent.EXTRA_STREAM) as? Uri)?.let { out.add(it) }
        } else {
            (if (Build.VERSION.SDK_INT >= 33) intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java) else intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM))?.let { out.addAll(it) }
        }
        intent.clipData?.let { c -> for (i in 0 until c.itemCount) c.getItemAt(i).uri?.let { out.add(it) } }
        return out.toList()
    }
}
