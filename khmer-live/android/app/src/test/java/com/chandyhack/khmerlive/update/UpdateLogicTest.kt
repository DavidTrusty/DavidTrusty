package com.chandyhack.khmerlive.update

import com.chandyhack.khmerlive.update.UpdateVerifier.Problem
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test

class UpdateLogicTest {
    private val base = "https://translate.chandyhack.com/"
    private val releaseCert = "release-certificate-DER".toByteArray()
    private val debugCert = "debug-certificate-DER".toByteArray()
    private val apk = "apk bytes".toByteArray()

    private fun manifest(vararg over: Pair<String, Any?>): String {
        val j = JSONObject()
            .put("platform", "android").put("versionCode", 301).put("versionName", "3.0.1").put("apkUrl", "updates/khmer-live-3.0.1.apk")
            .put("sha256", UpdateVerifier.sha256Hex(apk)).put("size", apk.size).put("certSha256", UpdateVerifier.sha256Hex(releaseCert).uppercase().chunked(2).joinToString(":"))
            .put("minSdk", 29).put("notesKm", "កែលម្អ").put("notesEn", "Fixes").put("published", "2026-12-04T10:00:00Z")
        for ((k, v) in over) if (v == null) j.remove(k) else j.put(k, v)
        return j.toString()
    }

    @Test fun parsesAValidManifestAndResolvesTheApkUrl() {
        val m = UpdateManifest.parse(manifest(), base)
        assertEquals(301, m.versionCode)
        assertEquals("https://translate.chandyhack.com/updates/khmer-live-3.0.1.apk", m.apkUrl)
        assertEquals(UpdateVerifier.sha256Hex(releaseCert), m.certSha256) // "AB:CD:…" normalised
        assertEquals("កែលម្អ", m.notesKm)
        assertEquals("https://translate.chandyhack.com/api/update.php?platform=android", UpdateManifest.manifestUrl(base))
    }

    @Test fun rejectsAnythingDoubtful() {
        val bad = listOf(
            "platform" to "ios", "versionCode" to 0, "versionName" to "", "sha256" to "abc", "certSha256" to "zz", "size" to 0,
            "size" to 400L * 1024 * 1024, "apkUrl" to "http://translate.chandyhack.com/x.apk", "apkUrl" to "", "apkUrl" to "https://a@b.com/x.apk",
            "sha256" to null, "certSha256" to null,
        )
        for (b in bad) try { UpdateManifest.parse(manifest(b), base); fail("accepted $b") } catch (_: UpdateManifest.Invalid) { }
        try { UpdateManifest.parse("not json", base); fail() } catch (_: UpdateManifest.Invalid) { }
        // an absolute https URL elsewhere is allowed (e.g. a GitHub release); the hash and certificate still decide
        assertEquals("https://example.org/a.apk", UpdateManifest.parse(manifest("apkUrl" to "https://example.org/a.apk"), base).apkUrl)
    }

    @Test fun versionAndSdk() {
        assertTrue(UpdateVerifier.isNewer(301, 300)); assertFalse(UpdateVerifier.isNewer(300, 300)); assertFalse(UpdateVerifier.isNewer(299, 300))
        val m = UpdateManifest.parse(manifest(), base)
        assertNull(UpdateVerifier.precheck(m, 300, 34))
        assertEquals(Problem.NOT_NEWER, UpdateVerifier.precheck(m, 301, 34))
        assertEquals(Problem.SDK_TOO_OLD, UpdateVerifier.precheck(UpdateManifest.parse(manifest("minSdk" to 35), base), 300, 34))
        // api/update.php sends minSdk 0 when the owner's android.json has none: the app's own minimum (29) applies
        assertEquals(29, UpdateManifest.parse(manifest("minSdk" to 0), base).minSdk)
        assertEquals(29, UpdateManifest.parse(manifest("minSdk" to null), base).minSdk)
    }

    @Test fun hashAndSize() {
        val m = UpdateManifest.parse(manifest(), base)
        assertNull(UpdateVerifier.checkFile(m, apk.size.toLong(), UpdateVerifier.sha256Hex(apk.inputStream())))
        assertEquals(Problem.SIZE_MISMATCH, UpdateVerifier.checkFile(m, apk.size + 1L, UpdateVerifier.sha256Hex(apk)))
        assertEquals(Problem.HASH_MISMATCH, UpdateVerifier.checkFile(m, apk.size.toLong(), UpdateVerifier.sha256Hex("other".toByteArray())))
        // known vector
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", UpdateVerifier.sha256Hex("abc".toByteArray()))
    }

    @Test fun certificatesMustMatchManifestAndInstalledApp() {
        val m = UpdateManifest.parse(manifest(), base)
        val pkg = "com.chandyhack.khmerlive"
        fun check(installed: List<ByteArray>, apkCerts: List<ByteArray>, apkPkg: String? = pkg, code: Long = 301) =
            UpdateVerifier.checkArchive(m, pkg, 300, installed, apkPkg, code, apkCerts)
        assertNull(check(listOf(releaseCert), listOf(releaseCert)))
        // the debug build cannot be updated by the release build: one-time reinstall (migration)
        assertEquals(Problem.CERT_DIFFERS_FROM_INSTALLED, check(listOf(debugCert), listOf(releaseCert)))
        // signed by someone else, even if the installed app matched
        assertEquals(Problem.CERT_NOT_IN_MANIFEST, check(listOf(debugCert), listOf(debugCert)))
        assertEquals(Problem.WRONG_PACKAGE, check(listOf(releaseCert), listOf(releaseCert), apkPkg = "com.evil"))
        assertEquals(Problem.NOT_AN_APK, check(listOf(releaseCert), emptyList(), apkPkg = null))
        assertEquals(Problem.VERSION_MISMATCH, check(listOf(releaseCert), listOf(releaseCert), code = 305))
        // an extra signer is not the same set
        assertEquals(Problem.CERT_DIFFERS_FROM_INSTALLED, check(listOf(releaseCert), listOf(releaseCert, debugCert)))
    }

    @Test fun stateMachine() {
        var now = 10_000_000L
        val sm = UpdateMachine(300) { now }
        val seen = ArrayList<String>()
        sm.listen { seen.add(it.state.wire) }
        assertTrue(sm.shouldCheck(0, force = false))
        assertFalse(sm.shouldCheck(now - 1000, force = false))
        assertTrue(sm.shouldCheck(now - 1000, force = true))
        assertTrue(sm.shouldCheck(now - UpdateMachine.SIX_HOURS, force = false))
        assertFalse(sm.beginDownload()) // nothing available yet
        assertTrue(sm.beginCheck())
        assertFalse(sm.beginCheck()) // busy
        assertFalse(sm.shouldCheck(0, force = true))
        val m = UpdateManifest.parse(manifest(), base)
        sm.checked(m)
        var j = JSONObject(sm.json())
        assertEquals(300, j.getInt("current")); assertEquals(301, j.getInt("available")); assertEquals("idle", j.getString("state")); assertEquals("3.0.1", j.getString("versionName"))
        assertTrue(sm.beginDownload())
        sm.progress(0.5); j = JSONObject(sm.json()); assertEquals("downloading", j.getString("state")); assertEquals(0.5, j.getDouble("progress"), 1e-9)
        sm.verifying(); sm.ready(); sm.installing()
        sm.failed("cancelled")
        j = JSONObject(sm.json())
        assertEquals("error", j.getString("state")); assertEquals("cancelled", j.getString("error")); assertEquals(301, j.getInt("available"))
        assertTrue("a new attempt is possible after an error", sm.beginDownload())
        assertEquals(listOf("checking", "idle", "downloading", "downloading", "verifying", "ready", "installing", "error", "downloading"), seen)
        sm.checked(null)
        j = JSONObject(sm.json()); assertTrue(j.isNull("available")); assertTrue(j.isNull("versionName"))
    }
}
