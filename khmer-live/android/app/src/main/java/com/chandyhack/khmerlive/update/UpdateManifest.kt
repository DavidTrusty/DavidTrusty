package com.chandyhack.khmerlive.update

import org.json.JSONObject
import java.net.URI

/**
 * The update manifest served (public, no token) at GET <web base>/api/update.php?platform=android:
 *
 *   {"platform":"android","versionCode":301,"versionName":"3.0.1","apkUrl":"updates/khmer-live-3.0.1.apk",
 *    "sha256":"<64 hex>","size":31234567,"certSha256":"<64 hex>","minSdk":29,
 *    "notesKm":"…","notesEn":"…","published":"2026-12-04T10:00:00Z"}
 *
 * Pure (org.json + java.net), unit-tested. Everything is validated; anything doubtful is refused.
 */
data class UpdateManifest(
    val versionCode: Int,
    val versionName: String,
    /** absolute https URL, already resolved against the base */
    val apkUrl: String,
    val sha256: String,
    val size: Long,
    val certSha256: String,
    val minSdk: Int,
    val notesKm: String,
    val notesEn: String,
    val published: String,
) {
    class Invalid(message: String) : Exception(message)

    companion object {
        const val MAX_SIZE = 300L * 1024 * 1024
        private val HEX64 = Regex("^[0-9a-f]{64}$")

        /** "AB:CD:…" or "abcd…" → lower-case hex without separators. */
        fun normHex(s: String?): String = (s ?: "").replace(":", "").replace(" ", "").trim().lowercase()

        @Throws(Invalid::class)
        fun parse(json: String, base: String): UpdateManifest {
            val j = try { JSONObject(json) } catch (e: Exception) { throw Invalid("not JSON") }
            if (j.optString("platform") != "android") throw Invalid("platform")
            val code = j.optInt("versionCode", 0)
            if (code <= 0) throw Invalid("versionCode")
            val name = j.optString("versionName", "").trim().take(40)
            if (name.isEmpty()) throw Invalid("versionName")
            val sha = normHex(j.optString("sha256"))
            if (!HEX64.matches(sha)) throw Invalid("sha256")
            val cert = normHex(j.optString("certSha256"))
            if (!HEX64.matches(cert)) throw Invalid("certSha256")
            val size = j.optLong("size", 0)
            if (size <= 0 || size > MAX_SIZE) throw Invalid("size")
            // api/update.php sends 0 when the owner's android.json leaves minSdk out: that means "the app's own minimum"
            val minSdk = j.optInt("minSdk", 0).let { if (it == 0) 29 else it }
            if (minSdk < 1) throw Invalid("minSdk")
            val url = resolve(base, j.optString("apkUrl", "")) ?: throw Invalid("apkUrl")
            return UpdateManifest(code, name, url, sha, size, cert, minSdk,
                j.optString("notesKm", "").take(2000), j.optString("notesEn", "").take(2000), j.optString("published", "").take(40))
        }

        /** Resolves [apkUrl] against [base]; only https results are accepted (or http on a local dev host). */
        fun resolve(base: String, apkUrl: String): String? {
            if (apkUrl.isBlank()) return null
            val u = try { URI(base.trim()).resolve(apkUrl.trim()) } catch (_: Exception) { return null }
            val scheme = u.scheme?.lowercase() ?: return null
            val host = u.host?.lowercase() ?: return null
            if (u.rawUserInfo != null) return null
            if (scheme != "https" && !(scheme == "http" && host in setOf("localhost", "127.0.0.1", "10.0.2.2"))) return null
            return u.toString()
        }

        /** Where the manifest lives for a web base address. */
        fun manifestUrl(base: String): String = base.trim().trimEnd('/') + "/api/update.php?platform=android"
    }
}
