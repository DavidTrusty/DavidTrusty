package com.chandyhack.chandydocument

import org.json.JSONObject

/**
 * Pure helpers for the link between the website and the app (no Android classes: unit-tested on the JVM).
 *
 * Messages are small JSON objects with a "type". The website can only ASK the app for a few device features; it
 * can never make the app read files, open other sites or run code. Anything unknown is ignored.
 */
object Protocol {
    /** The site the app shows. Release and debug: exactly https://chandyhack.com (pinned by a unit test); only the
     *  separate "e2e" test build (own app ID, never signed for release) points at a local test server. */
    val ORIGIN: String = BuildConfig.SITE
    private val SITE = java.net.URI(ORIGIN)
    const val MAX_TEXT = 100_000           // characters of selected/shared text handed to the page
    const val MAX_MESSAGE = 90_000_000     // a saveFile message (base64 of at most 60 MB) is the largest
    val TYPES = setOf("getPayload", "close", "window", "share", "copy", "tts", "stt", "saveFile", "toast", "openMain")
    private val TOKEN = Regex("^[A-Za-z0-9_-]{16,64}$")

    /** The only origin allowed to talk to the app. Compared exactly (scheme, host, default port). */
    fun allowedOrigin(origin: String?): Boolean = origin == ORIGIN

    /** Same-site navigation stays inside the app; everything else opens in the browser. */
    fun isOwnSite(url: String?): Boolean {
        if (url == null) return false
        val u = try { java.net.URI(url) } catch (_: Exception) { return false }
        return u.scheme == SITE.scheme && u.host != null && u.host.equals(SITE.host, ignoreCase = true) && port(u) == port(SITE)
    }
    private fun port(u: java.net.URI) = if (u.port != -1) u.port else if (u.scheme == "https") 443 else 80

    /**
     * Text shared with "Share → Chandy AI". A shared web page usually arrives as its title (EXTRA_SUBJECT) plus its
     * address (EXTRA_TEXT); both are kept so the answer knows what the page is. Bounded like any other text.
     */
    fun sharedText(text: CharSequence?, subject: CharSequence?): String? {
        val t = cleanText(text)
        val sub = cleanText(subject)?.take(300)
        if (sub == null || (t != null && t.contains(sub))) return t
        return cleanText(if (t == null) sub else sub + "\n" + t)
    }

    /** Parse a message from the page; null for anything malformed, oversized or unknown. */
    fun parse(raw: String?): JSONObject? {
        if (raw == null || raw.length > MAX_MESSAGE) return null
        val o = try { JSONObject(raw) } catch (_: Exception) { return null }
        val type = o.optString("type", "")
        return if (type in TYPES) o else null
    }

    /** Text handed over by another app: trimmed to a safe size; null when empty. */
    fun cleanText(t: CharSequence?): String? {
        val s = t?.toString()?.replace("\u0000", "")?.trim() ?: return null
        if (s.isEmpty()) return null
        return if (s.length > MAX_TEXT) s.substring(0, MAX_TEXT) else s
    }

    /** The payload message for the assistant page. kind: process_text | share | screen */
    fun payload(text: String?, imagePath: String?, app: String?, kind: String, re: String? = null): String {
        val o = JSONObject()
        o.put("type", "payload")
        if (re != null) o.put("re", re)
        o.put("text", text ?: "")
        if (imagePath != null) o.put("image", imagePath)
        o.put("app", (app ?: "").take(80))
        o.put("kind", kind)
        return o.toString()
    }

    fun reply(re: String?, type: String, fill: (JSONObject) -> Unit = {}): String {
        val o = JSONObject().put("type", type)
        if (re != null) o.put("re", re)
        fill(o)
        return o.toString()
    }

    fun isToken(t: String?): Boolean = t != null && TOKEN.matches(t)

    /** Path the page fetches a shared file from (served by the app, same origin, never sent to the server). */
    fun sharedPath(token: String) = "/__native/shared/$token"

    /** Token from a request path, or null. */
    fun tokenOf(path: String?): String? {
        if (path == null || !path.startsWith("/__native/shared/")) return null
        val t = path.removePrefix("/__native/shared/")
        return if (isToken(t)) t else null
    }

    /** A file name safe to offer in Android's "save" screen. */
    fun safeName(name: String?): String {
        val n = (name ?: "").replace(Regex("[\\\\/:*?\"<>|\\u0000-\\u001f]"), "_").trim().take(120)
        return if (n.isEmpty() || n == "." || n == "..") "ChandyDocument" else n
    }

    /** versionCode scheme: major*10000 + minor*100 + patch (4.0.0 -> 40000). Must always increase. */
    fun versionCode(name: String): Int {
        val p = name.split('.', '-').take(3).map { it.toIntOrNull() ?: 0 }
        return p.getOrElse(0) { 0 } * 10000 + p.getOrElse(1) { 0 } * 100 + p.getOrElse(2) { 0 }
    }

    /** Speech rate from the page (0.5–2.0). */
    fun rate(v: Double): Float = v.coerceIn(0.5, 2.0).toFloat()
}
