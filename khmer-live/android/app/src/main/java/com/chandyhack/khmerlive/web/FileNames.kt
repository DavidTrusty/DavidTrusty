package com.chandyhack.khmerlive.web

/**
 * Export file names are Latin-only (khmer-live/CLAUDE.md conventions: Khmer names turned into
 * "download" in browsers and some apps). Pure, unit-tested.
 */
object FileNames {
    private val EXT = mapOf(
        "application/pdf" to "pdf", "text/plain" to "txt", "text/html" to "html", "application/json" to "json",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" to "docx",
        "image/png" to "png", "image/jpeg" to "jpg", "audio/mpeg" to "mp3", "application/zip" to "zip",
        "application/octet-stream" to "bin",
    )

    fun safe(name: String?, mime: String?): String {
        var n = (name ?: "").substringAfterLast('/').substringAfterLast('\\')
            .replace(Regex("[^A-Za-z0-9._-]+"), "-").replace(Regex("-{2,}"), "-").trim('-', '.')
        if (n.length > 80) {
            val ext = n.substringAfterLast('.', "").take(8)
            n = n.take(80 - ext.length - 1).trimEnd('-', '.') + if (ext.isNotEmpty()) ".$ext" else ""
        }
        if (n.isEmpty() || n.startsWith(".")) n = "khmer-live$n"
        val ext = EXT[(mime ?: "").lowercase().substringBefore(';').trim()]
        if (!n.contains('.') && ext != null) n = "$n.$ext"
        return n
    }

    /** MIME types the app may write/share; anything else becomes application/octet-stream. */
    fun safeMime(mime: String?): String {
        val m = (mime ?: "").lowercase().substringBefore(';').trim()
        return if (Regex("^[a-z]+/[a-z0-9.+-]+$").matches(m)) m else "application/octet-stream"
    }
}
