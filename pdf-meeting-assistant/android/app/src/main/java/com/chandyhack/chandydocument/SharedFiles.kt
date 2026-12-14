package com.chandyhack.chandydocument

import android.content.Context
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.WebResourceResponse
import java.io.ByteArrayInputStream
import java.security.SecureRandom

/**
 * Files another app shared with ChandyDocument (a screenshot for the assistant, a PDF for the library).
 * Kept in memory only, for 15 minutes, under a random token, and served to the page at
 * https://chandyhack.com/__native/shared/<token> by the app itself — the request never reaches the server.
 */
object SharedFiles {
    private const val MAX_BYTES = 50L * 1024 * 1024
    private const val TTL_MS = 15 * 60_000L
    private class Item(val bytes: ByteArray, val mime: String, val name: String, val at: Long)
    private val items = LinkedHashMap<String, Item>()
    private val rnd = SecureRandom()

    @Synchronized
    fun put(bytes: ByteArray, mime: String, name: String): String {
        prune()
        val b = ByteArray(18); rnd.nextBytes(b)
        val token = android.util.Base64.encodeToString(b, android.util.Base64.URL_SAFE or android.util.Base64.NO_WRAP or android.util.Base64.NO_PADDING)
        items[token] = Item(bytes, mime, name, System.currentTimeMillis())
        while (items.size > 12) items.remove(items.keys.first())
        return token
    }

    /** Copy a content:// file into memory. Returns the token, or null (too large, unreadable). */
    fun fromUri(ctx: Context, uri: Uri): String? {
        return try {
            val cr = ctx.contentResolver
            var name = "document"
            var size = -1L
            cr.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE), null, null, null)?.use { c ->
                if (c.moveToFirst()) {
                    c.getString(0)?.let { name = it }
                    if (!c.isNull(1)) size = c.getLong(1)
                }
            }
            if (size > MAX_BYTES) return null
            val bytes = cr.openInputStream(uri)?.use { input ->
                val out = java.io.ByteArrayOutputStream()
                val buf = ByteArray(64 * 1024)
                var total = 0L
                while (true) {
                    val n = input.read(buf); if (n < 0) break
                    total += n; if (total > MAX_BYTES) return null
                    out.write(buf, 0, n)
                }
                out.toByteArray()
            } ?: return null
            put(bytes, cr.getType(uri) ?: "application/octet-stream", Protocol.safeName(name))
        } catch (_: Exception) { null }
    }

    /** The response for a /__native/shared/<token> request, or null when the path is not ours. */
    @Synchronized
    fun response(path: String?): WebResourceResponse? {
        if (path == null || !path.startsWith("/__native/")) return null
        prune()
        val t = Protocol.tokenOf(path)
        val it = t?.let { items[it] }
            ?: return WebResourceResponse("text/plain", "utf-8", 404, "Not Found", mapOf("Cache-Control" to "no-store"), ByteArrayInputStream(ByteArray(0)))
        val headers = mapOf(
            "Cache-Control" to "no-store",
            "X-Name" to java.net.URLEncoder.encode(it.name, "UTF-8"),
            "Access-Control-Expose-Headers" to "X-Name",
        )
        return WebResourceResponse(it.mime, null, 200, "OK", headers, ByteArrayInputStream(it.bytes))
    }

    @Synchronized
    fun clear() { items.clear() }

    /** True while a token still refers to a file held here (not expired). */
    @Synchronized
    fun has(token: String?): Boolean { prune(); return token != null && Protocol.isToken(token) && items.containsKey(token) }

    private fun prune() {
        val now = System.currentTimeMillis()
        items.entries.removeAll { now - it.value.at > TTL_MS }
    }
}
