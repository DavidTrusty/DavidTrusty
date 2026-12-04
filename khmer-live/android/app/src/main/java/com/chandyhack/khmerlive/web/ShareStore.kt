package com.chandyhack.khmerlive.web

import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.IOException
import java.io.InputStream
import java.io.RandomAccessFile
import java.util.Base64
import java.util.UUID

/**
 * Files shared INTO the app (screenshots, Telegram voice messages, text) waiting for the web app.
 * Pure java.io (no Android), unit-tested.
 *
 *  - Content is copied into the app's private cache folder [dir]; nothing is read except the item the
 *    user deliberately shared. At most [maxBytes] per item (default 50 MB); larger → [TooLarge], and
 *    the partial copy is deleted.
 *  - The list survives a process restart (index.json in the same folder) until the web app releases
 *    an item or [maxAgeMs] passes.
 *  - readShare returns base64 chunks of at most [maxChunk] bytes.
 */
class ShareStore(
    private val dir: File,
    private val maxBytes: Long = 50L * 1024 * 1024,
    private val maxChunk: Int = 1024 * 1024,
    private val maxItems: Int = 20,
    private val maxAgeMs: Long = 24 * 3600_000L,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    data class Item(val id: String, val type: String, val name: String, val mime: String, val size: Long, val addedAt: Long) {
        fun toJson(): JSONObject = JSONObject().put("id", id).put("type", type).put("name", name).put("mime", mime).put("size", size)
    }

    class TooLarge(val limit: Long) : IOException("shared file is larger than $limit bytes")

    private val items = LinkedHashMap<String, Item>()

    init { load(); prune() }

    @Synchronized
    fun pending(): List<Item> { prune(); return items.values.toList() }

    @Synchronized
    fun pendingJson(): String = JSONArray().apply { pending().forEach { put(it.toJson()) } }.toString()

    @Synchronized fun get(id: String): Item? = items[id]

    /**
     * Copies [input] into the store. [type] is "image" | "audio" | "text". Throws [TooLarge] when the
     * content exceeds the limit (also when [declaredSize] already says so — then nothing is read).
     */
    fun add(type: String, name: String, mime: String, input: InputStream, declaredSize: Long = -1): Item {
        require(type in TYPES) { "type" }
        if (declaredSize > maxBytes) throw TooLarge(maxBytes)
        dir.mkdirs()
        val id = UUID.randomUUID().toString().replace("-", "").take(16)
        val f = File(dir, id)
        var total = 0L
        try {
            f.outputStream().use { out ->
                val buf = ByteArray(64 * 1024)
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > maxBytes) throw TooLarge(maxBytes)
                    out.write(buf, 0, n)
                }
            }
        } catch (e: IOException) { f.delete(); throw e }
        val item = Item(id, type, cleanName(name, type, mime), mime.ifBlank { "application/octet-stream" }, total, clock())
        synchronized(this) {
            items[id] = item
            while (items.size > maxItems) release(items.keys.first())
            save()
        }
        return item
    }

    /** base64 of [length] bytes from [offset]; "" for an unknown id or a range outside the file. */
    @Synchronized
    fun read(id: String, offset: Long, length: Int): String {
        val item = items[id] ?: return ""
        if (offset < 0 || length <= 0 || offset >= item.size) return ""
        val n = minOf(length.toLong(), maxChunk.toLong(), item.size - offset).toInt()
        val buf = ByteArray(n)
        RandomAccessFile(File(dir, id), "r").use { raf -> raf.seek(offset); raf.readFully(buf) }
        return Base64.getEncoder().encodeToString(buf)
    }

    @Synchronized
    fun release(id: String) {
        if (!ID.matches(id)) return
        items.remove(id)
        File(dir, id).delete()
        save()
    }

    @Synchronized
    private fun prune() {
        val now = clock()
        items.values.filter { now - it.addedAt > maxAgeMs || !File(dir, it.id).isFile }.map { it.id }.forEach { items.remove(it); File(dir, it).delete() }
        // stray files without an index entry (e.g. a copy interrupted by a crash)
        dir.listFiles()?.filter { it.name != INDEX && it.name !in items }?.forEach { it.delete() }
    }

    private fun load() {
        val f = File(dir, INDEX)
        if (!f.isFile) return
        try {
            val a = JSONArray(f.readText())
            for (i in 0 until a.length()) {
                val o = a.getJSONObject(i)
                val it = Item(o.getString("id"), o.getString("type"), o.getString("name"), o.getString("mime"), o.getLong("size"), o.optLong("addedAt", 0))
                if (ID.matches(it.id) && it.type in TYPES) items[it.id] = it
            }
        } catch (_: Exception) { items.clear() }
    }

    private fun save() {
        dir.mkdirs()
        val a = JSONArray()
        for (it in items.values) a.put(it.toJson().put("addedAt", it.addedAt))
        File(dir, INDEX).writeText(a.toString())
    }

    companion object {
        const val INDEX = "index.json"
        val TYPES = setOf("image", "audio", "text")
        private val ID = Regex("^[0-9a-f]{16}$")

        /** image/... → image, audio/... (and Ogg/Opus containers) → audio, text/plain → text, else null (not accepted). */
        fun typeOf(mime: String?): String? {
            val m = mime?.lowercase()?.substringBefore(';')?.trim() ?: return null
            return when {
                m.startsWith("image/") -> "image"
                m.startsWith("audio/") || m == "application/ogg" || m == "video/ogg" -> "audio"
                m == "text/plain" -> "text"
                else -> null
            }
        }

        /** A display name without path parts or control characters; a sensible default when there is none. */
        fun cleanName(name: String?, type: String, mime: String): String {
            val base = (name ?: "").substringAfterLast('/').substringAfterLast('\\').filter { it >= ' ' && it != '\u007f' }.trim().take(120)
            if (base.isNotEmpty() && base != "." && base != "..") return base
            val ext = when (mime.lowercase().substringBefore(';')) {
                "image/png" -> "png"; "image/jpeg" -> "jpg"; "image/webp" -> "webp"
                "audio/ogg", "application/ogg", "audio/opus" -> "ogg"; "audio/mp4", "audio/m4a", "audio/x-m4a", "audio/aac" -> "m4a"
                "audio/mpeg" -> "mp3"; "audio/wav", "audio/x-wav" -> "wav"; "text/plain" -> "txt"
                else -> "bin"
            }
            return "shared-$type.$ext"
        }
    }
}
