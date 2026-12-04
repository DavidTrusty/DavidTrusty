package com.chandyhack.khmerlive.web

import java.net.URI

/**
 * Origin rules of the web shell. Pure (java.net.URI only), unit-tested.
 *
 * An origin is scheme + host + port (default ports made explicit, host lower-cased). The bridge
 * answers only when the page's origin equals the configured web address's origin; navigation to any
 * other origin leaves the app (external browser).
 */
object OriginGuard {
    /** "https://translate.chandyhack.com:443" or null when [url] is not an http(s) URL. */
    fun origin(url: String?): String? {
        if (url.isNullOrBlank()) return null
        val u = try { URI(url.trim()) } catch (_: Exception) { return null }
        val scheme = u.scheme?.lowercase() ?: return null
        if (scheme != "https" && scheme != "http") return null
        val host = u.host?.lowercase()?.takeIf { it.isNotEmpty() } ?: return null
        if (u.rawUserInfo != null) return null // "https://good.com@evil.com" style addresses are never trusted
        val port = if (u.port != -1) u.port else if (scheme == "https") 443 else 80
        return "$scheme://$host:$port"
    }

    fun sameOrigin(a: String?, b: String?): Boolean {
        val oa = origin(a) ?: return false
        return oa == origin(b)
    }

    /** Hosts where plain http is acceptable (development on the same machine / emulator only). */
    private val LOCAL = setOf("localhost", "127.0.0.1", "10.0.2.2")

    /**
     * Validates a web address typed in the advanced screen or handed over by setSession. Returns the
     * normalised address (with a trailing slash when it has no path) or null when it is not allowed:
     * https only (plain http only for a local development server), no user info, no fragment.
     */
    fun normaliseBase(input: String?): String? {
        val s = input?.trim().orEmpty()
        if (s.isEmpty()) return null
        val u = try { URI(s) } catch (_: Exception) { return null }
        val scheme = u.scheme?.lowercase() ?: return null
        val host = u.host?.lowercase() ?: return null
        if (u.rawUserInfo != null || u.rawFragment != null) return null
        if (scheme != "https" && !(scheme == "http" && host in LOCAL)) return null
        val path = (u.rawPath ?: "").ifEmpty { "/" }
        val port = if (u.port != -1) ":${u.port}" else ""
        val query = u.rawQuery?.let { "?$it" } ?: ""
        return "$scheme://$host$port$path$query"
    }

    /**
     * The API base for the native media service, from the server address the web app hands over:
     * "https://host/" or "https://host/api" → "https://host" (ApiClient appends /api/<file>).
     */
    fun apiBase(serverUrl: String?): String? {
        val n = normaliseBase(serverUrl) ?: return null
        val noQuery = n.substringBefore('?').trimEnd('/')
        return if (noQuery.endsWith("/api")) noQuery.removeSuffix("/api") else noQuery
    }

    /** True for URLs the WebView may load itself (same origin); everything else goes to the browser. */
    fun stayInApp(target: String?, base: String?): Boolean = sameOrigin(target, base)

    /** Schemes that may be handed to another app when the page links to them. */
    fun externalAllowed(url: String?): Boolean {
        val scheme = try { URI(url ?: return false).scheme?.lowercase() } catch (_: Exception) { null } ?: return false
        return scheme in setOf("https", "http", "mailto", "tel", "sms")
    }
}
