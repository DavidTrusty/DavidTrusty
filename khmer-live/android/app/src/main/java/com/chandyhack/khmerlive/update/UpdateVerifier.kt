package com.chandyhack.khmerlive.update

import java.io.File
import java.io.InputStream
import java.security.MessageDigest

/**
 * The checks an update must pass before Android is even asked to install it. Pure, unit-tested.
 * Android shows its own confirmation afterwards; nothing is installed silently.
 */
object UpdateVerifier {
    enum class Problem {
        NOT_NEWER, SDK_TOO_OLD, SIZE_MISMATCH, HASH_MISMATCH, NOT_AN_APK, WRONG_PACKAGE,
        VERSION_MISMATCH, CERT_NOT_IN_MANIFEST,
        /** the download is signed by the published key, but the installed app is not (the debug build): a one-time reinstall is needed */
        CERT_DIFFERS_FROM_INSTALLED,
    }

    fun isNewer(available: Int, installed: Int): Boolean = available > installed

    fun sdkOk(minSdk: Int, deviceSdk: Int): Boolean = deviceSdk >= minSdk

    fun sha256Hex(bytes: ByteArray): String = hex(MessageDigest.getInstance("SHA-256").digest(bytes))

    fun sha256Hex(input: InputStream): String {
        val md = MessageDigest.getInstance("SHA-256")
        val buf = ByteArray(64 * 1024)
        while (true) { val n = input.read(buf); if (n < 0) break; md.update(buf, 0, n) }
        return hex(md.digest())
    }

    fun sha256Hex(file: File): String = file.inputStream().use { sha256Hex(it) }

    fun hex(b: ByteArray): String = buildString(b.size * 2) { for (x in b) append("%02x".format(x.toInt() and 0xff)) }

    /** Before downloading: is this manifest an update for this phone at all? */
    fun precheck(m: UpdateManifest, installedCode: Int, deviceSdk: Int): Problem? = when {
        !isNewer(m.versionCode, installedCode) -> Problem.NOT_NEWER
        !sdkOk(m.minSdk, deviceSdk) -> Problem.SDK_TOO_OLD
        else -> null
    }

    /** The downloaded file matches the manifest byte for byte. */
    fun checkFile(m: UpdateManifest, size: Long, sha256: String): Problem? = when {
        size != m.size -> Problem.SIZE_MISMATCH
        !sha256.equals(m.sha256, ignoreCase = true) -> Problem.HASH_MISMATCH
        else -> null
    }

    /**
     * What Android's PackageManager read from the downloaded APK, compared with the manifest and with
     * the INSTALLED app. Certificates are DER bytes of the signers ("apk contents signers").
     * Required: same package, the manifest's version (and higher than installed), the manifest's
     * certificate, and exactly the same set of signers as the installed app.
     */
    fun checkArchive(
        m: UpdateManifest,
        installedPackage: String, installedCode: Int, installedCerts: List<ByteArray>,
        apkPackage: String?, apkCode: Long, apkCerts: List<ByteArray>,
    ): Problem? {
        if (apkPackage == null || apkCerts.isEmpty()) return Problem.NOT_AN_APK
        if (apkPackage != installedPackage) return Problem.WRONG_PACKAGE
        if (apkCode != m.versionCode.toLong()) return Problem.VERSION_MISMATCH
        if (!isNewer(m.versionCode, installedCode)) return Problem.NOT_NEWER
        val apk = apkCerts.map { sha256Hex(it) }.toSet()
        if (m.certSha256 !in apk) return Problem.CERT_NOT_IN_MANIFEST
        val installed = installedCerts.map { sha256Hex(it) }.toSet()
        if (installed.isEmpty() || installed != apk) return Problem.CERT_DIFFERS_FROM_INSTALLED
        return null
    }
}
