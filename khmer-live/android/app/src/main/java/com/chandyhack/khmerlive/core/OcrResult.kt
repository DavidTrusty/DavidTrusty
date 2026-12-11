package com.chandyhack.khmerlive.core

import org.json.JSONArray
import org.json.JSONObject

/**
 * 3.8 camera translation: what the on-device text recogniser (Google ML Kit) found, reduced to the shape the
 * page expects (app/src/tools/ocr.ts, `OcrResult`). Pure (org.json only), JVM-tested; the recogniser itself is in
 * `OcrEngine` (Android). Boxes are fractions 0…1 of the image, so the page can place overlays at any size.
 */
object OcrResult {
    /** Scripts ML Kit reads on the device. Anything else (Khmer, Thai, Cyrillic, Arabic …) is the server's job. */
    val SCRIPTS = listOf("latin", "chinese", "japanese", "korean", "devanagari")

    data class Block(val text: String, val lang: String, val left: Int, val top: Int, val right: Int, val bottom: Int, val lines: Int)

    /** Letters and digits in [s] (spaces and punctuation do not make a reading). */
    fun signal(s: String): Int = s.count { Character.isLetterOrDigit(it) }

    /** The scripts to try for a request: the user's choice, or Latin then Chinese for "auto" (Chinese also reads Latin). */
    fun plan(script: String, remembered: String?): List<String> = when {
        script in SCRIPTS -> listOf(script)
        remembered != null && remembered in SCRIPTS -> listOf(remembered) + listOf("latin", "chinese").filter { it != remembered }
        else -> listOf("latin", "chinese")
    }

    /** "auto" stops at the first script that read at least this many letters/digits. */
    const val ENOUGH = 4

    private fun lang(tag: String?): String {
        val t = (tag ?: "").lowercase().trim()
        if (t.isEmpty() || t == "und") return "und"
        val base = t.split('-', '_').first()
        return if (Regex("^[a-z]{2,3}$").matches(base)) base else "und"
    }

    fun json(ok: Boolean, id: String, engine: String, script: String, ms: Long, w: Int, h: Int, blocks: List<Block>, error: String = ""): String {
        val arr = JSONArray()
        if (w > 0 && h > 0) for (b in blocks.take(80)) {
            val text = b.text.trim().take(2000)
            if (text.isEmpty()) continue
            fun fx(v: Int) = (v.toDouble() / w).coerceIn(0.0, 1.0)
            fun fy(v: Int) = (v.toDouble() / h).coerceIn(0.0, 1.0)
            val x0 = fx(minOf(b.left, b.right)); val x1 = fx(maxOf(b.left, b.right))
            val y0 = fy(minOf(b.top, b.bottom)); val y1 = fy(maxOf(b.top, b.bottom))
            if (x1 - x0 <= 0.0 || y1 - y0 <= 0.0) continue
            arr.put(JSONObject().put("text", text).put("lang", lang(b.lang)).put("lines", b.lines.coerceAtLeast(1))
                .put("box", JSONArray().put(r(x0)).put(r(y0)).put(r(x1)).put(r(y1))))
        }
        return JSONObject().put("id", id).put("ok", ok).put("engine", engine).put("script", script).put("ms", ms)
            .put("w", w).put("h", h).put("blocks", arr).put("error", error).toString()
    }

    private fun r(d: Double) = Math.round(d * 10000) / 10000.0

    /** A data URL or bare base64 → the base64 part; null when it is not a JPEG/PNG/WebP picture or too large (6 MB). */
    fun base64Of(dataUrl: String?): String? {
        val s = dataUrl?.trim() ?: return null
        val b64 = if (s.startsWith("data:")) {
            val comma = s.indexOf(',')
            val head = if (comma > 0) s.substring(0, comma) else return null
            if (!Regex("^data:image/(jpeg|png|webp);base64$").matches(head)) return null
            s.substring(comma + 1)
        } else s
        if (b64.isEmpty() || b64.length > 8_000_000 || !Regex("^[A-Za-z0-9+/=\\s]+$").matches(b64)) return null
        return b64
    }
}
