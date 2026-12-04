package com.chandyhack.khmerlive.update

import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import com.chandyhack.khmerlive.Notifications
import com.chandyhack.khmerlive.Prefs
import com.chandyhack.khmerlive.R
import okhttp3.OkHttpClient
import okhttp3.Request
import java.io.File
import java.io.IOException
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/**
 * Secure in-app updates (docs/ANDROID_RELEASE.md):
 *  1. GET <web base>/api/update.php?platform=android (public manifest) — at start at most every 6 h, or on demand;
 *  2. download the APK over HTTPS into app-private storage, with progress;
 *  3. verify size + SHA-256 against the manifest;
 *  4. read the APK's signing certificate with PackageManager and require it to equal the manifest's
 *     certSha256 AND the installed app's own certificate; same package; higher versionCode;
 *  5. hand it to Android's PackageInstaller with "user action required": Android shows its own
 *     confirmation — never a silent install. The file is deleted once Android has its copy.
 * Settings and the WebView's data survive a normal update (same signature, same package).
 */
class Updater private constructor(private val app: Context) {
    private val prefs = Prefs(app)
    private val installedCode: Int = pkgInfo(0).longVersionCode.toInt()
    val machine = UpdateMachine(installedCode)
    private val worker = Executors.newSingleThreadExecutor { r -> Thread(r, "kl-update").apply { isDaemon = true } }
    private val http = OkHttpClient.Builder().followSslRedirects(false) // never from https to http
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(60, TimeUnit.SECONDS).build()
    private val dir = File(app.noBackupFilesDir, "updates")
    @Volatile private var waitingForSourcePermission = false
    /** the web app shows its own update UI (it asked for the status): the native card then stays hidden */
    @Volatile var webHasUi = false

    init { dir.listFiles()?.forEach { it.delete() } } // leftovers of an earlier run

    private fun pkgInfo(flags: Int): PackageInfo = if (Build.VERSION.SDK_INT >= 33)
        app.packageManager.getPackageInfo(app.packageName, PackageManager.PackageInfoFlags.of(flags.toLong()))
    else @Suppress("DEPRECATION") app.packageManager.getPackageInfo(app.packageName, flags)

    /** Automatic check (app start): at most every 6 hours. Posts the "ការធ្វើបច្ចុប្បន្នភាព" notification once per version. */
    fun checkIfDue() = check(force = false)

    fun check(force: Boolean) {
        if (!machine.shouldCheck(prefs.lastUpdateCheck, force)) return
        if (!machine.beginCheck()) return
        worker.execute {
            try {
                val base = prefs.webUrl
                val body = http.newCall(Request.Builder().url(UpdateManifest.manifestUrl(base)).header("Cache-Control", "no-store").build()).execute().use { r ->
                    if (r.code == 404) { prefs.lastUpdateCheck = System.currentTimeMillis(); machine.checked(null); return@execute }
                    if (!r.isSuccessful) throw IOException("HTTP ${r.code}")
                    r.body?.string() ?: ""
                }
                val m = UpdateManifest.parse(body, base)
                prefs.lastUpdateCheck = System.currentTimeMillis()
                val ok = UpdateVerifier.precheck(m, installedCode, Build.VERSION.SDK_INT) == null
                machine.checked(if (ok) m else null)
                if (ok && !force && prefs.updateNotifiedCode != m.versionCode) {
                    prefs.updateNotifiedCode = m.versionCode
                    try { app.getSystemService(NotificationManager::class.java).notify(Notifications.ID_UPDATE, Notifications.update(app, m.versionName, m.notesKm)) } catch (_: Exception) { }
                }
            } catch (e: UpdateManifest.Invalid) { Log.w(TAG, "manifest", e); machine.checked(null); machine.failed("manifest") }
            catch (e: Exception) { Log.w(TAG, "check", e); machine.checked(null); machine.failed("network") }
        }
    }

    /** Download → verify → install (Android asks the user). */
    fun start() {
        val s = machine.snapshot
        if (s.state == UpdateMachine.State.READY || waitingForSourcePermission) { worker.execute { install() }; return }
        if (!machine.beginDownload()) return
        val m = s.available ?: return
        worker.execute {
            val file = File(dir, "update.apk")
            try {
                download(m, file)
                machine.verifying()
                val problem = verify(m, file)
                if (problem != null) { file.delete(); machine.failed(code(problem)); return@execute }
                machine.ready()
                install()
            } catch (e: Exception) { Log.w(TAG, "download", e); file.delete(); machine.failed(if (e is IOException) "network" else "storage") }
        }
    }

    private fun download(m: UpdateManifest, file: File) {
        dir.mkdirs()
        val part = File(dir, "update.part")
        http.newCall(Request.Builder().url(m.apkUrl).build()).execute().use { r ->
            if (!r.isSuccessful) throw IOException("HTTP ${r.code}")
            if (!r.request.url.isHttps && r.request.url.host !in setOf("localhost", "127.0.0.1", "10.0.2.2")) throw IOException("not https")
            val body = r.body ?: throw IOException("empty")
            var got = 0L
            part.outputStream().use { out ->
                body.byteStream().use { input ->
                    val buf = ByteArray(64 * 1024)
                    var lastReport = 0L
                    while (true) {
                        val n = input.read(buf)
                        if (n < 0) break
                        got += n
                        if (got > m.size) throw IOException("larger than announced")
                        out.write(buf, 0, n)
                        if (got - lastReport > 256 * 1024) { lastReport = got; machine.progress(got.toDouble() / m.size) }
                    }
                }
            }
        }
        if (!part.renameTo(file)) throw IOException("rename")
    }

    /** All checks of [UpdateVerifier]; null = good. */
    private fun verify(m: UpdateManifest, file: File): UpdateVerifier.Problem? {
        UpdateVerifier.checkFile(m, file.length(), UpdateVerifier.sha256Hex(file))?.let { return it }
        val pm = app.packageManager
        val archive: PackageInfo? = if (Build.VERSION.SDK_INT >= 33)
            pm.getPackageArchiveInfo(file.path, PackageManager.PackageInfoFlags.of(PackageManager.GET_SIGNING_CERTIFICATES.toLong()))
        else @Suppress("DEPRECATION") pm.getPackageArchiveInfo(file.path, PackageManager.GET_SIGNING_CERTIFICATES)
        val installed = pkgInfo(PackageManager.GET_SIGNING_CERTIFICATES)
        return UpdateVerifier.checkArchive(
            m,
            installedPackage = app.packageName, installedCode = installedCode, installedCerts = signers(installed),
            apkPackage = archive?.packageName, apkCode = archive?.longVersionCode ?: 0L,
            apkCerts = archive?.let { signers(it) } ?: emptyList(),
        )
    }

    private fun signers(p: PackageInfo): List<ByteArray> {
        val si = p.signingInfo
        if (si != null) return si.apkContentsSigners.map { it.toByteArray() }
        @Suppress("DEPRECATION") return p.signatures?.map { it.toByteArray() } ?: emptyList()
    }

    private fun install() {
        val file = File(dir, "update.apk")
        if (!file.isFile) { machine.failed("storage"); return }
        val pm = app.packageManager
        if (!pm.canRequestPackageInstalls()) {
            // first time: Android's "allow from this source" page; the install continues when the user comes back
            waitingForSourcePermission = true
            machine.failed("allow_source")
            try {
                app.startActivity(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:${app.packageName}")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            } catch (_: Exception) { }
            return
        }
        waitingForSourcePermission = false
        machine.installing()
        try {
            val installer = pm.packageInstaller
            val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(app.packageName)
                setSize(file.length())
                setInstallReason(PackageManager.INSTALL_REASON_USER)
                if (Build.VERSION.SDK_INT >= 31) setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED) // never silent
                if (Build.VERSION.SDK_INT >= 33) setPackageSource(PackageInstaller.PACKAGE_SOURCE_DOWNLOADED_FILE)
            }
            val id = installer.createSession(params)
            installer.openSession(id).use { session ->
                session.openWrite("base.apk", 0, file.length()).use { out -> file.inputStream().use { it.copyTo(out) }; session.fsync(out) }
                file.delete() // Android has its own copy now
                val pi = PendingIntent.getBroadcast(app, id, Intent(app, InstallResultReceiver::class.java).setPackage(app.packageName),
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_MUTABLE) // mutable: Android adds the status extras
                session.commit(pi.intentSender)
            }
        } catch (e: Exception) { Log.w(TAG, "install", e); file.delete(); machine.failed("install_failed") }
    }

    /** Back in the app after the "allow from this source" page. */
    fun onAppResumed() {
        if (waitingForSourcePermission && app.packageManager.canRequestPackageInstalls() && File(dir, "update.apk").isFile) worker.execute { install() }
    }

    internal fun onInstallStatus(intent: Intent) {
        when (val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> {
                @Suppress("DEPRECATION") val confirm: Intent? = if (Build.VERSION.SDK_INT >= 33) intent.getParcelableExtra(Intent.EXTRA_INTENT, Intent::class.java) else intent.getParcelableExtra(Intent.EXTRA_INTENT)
                if (confirm != null) try { app.startActivity(confirm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (e: Exception) { machine.failed("install_failed") }
            }
            PackageInstaller.STATUS_SUCCESS -> machine.checked(null) // normally not seen: Android restarts the app
            PackageInstaller.STATUS_FAILURE_ABORTED -> machine.failed("cancelled")
            else -> { Log.w(TAG, "install status $status ${intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)}"); machine.failed("install_failed") }
        }
    }

    companion object {
        private const val TAG = "KhmerLive"
        // holds only the APPLICATION context (no activity), so this is not a leak
        @android.annotation.SuppressLint("StaticFieldLeak")
        @Volatile private var instance: Updater? = null
        fun get(ctx: Context): Updater = instance ?: synchronized(this) { instance ?: Updater(ctx.applicationContext).also { instance = it } }

        fun code(p: UpdateVerifier.Problem): String = when (p) {
            UpdateVerifier.Problem.CERT_DIFFERS_FROM_INSTALLED -> "migration"
            UpdateVerifier.Problem.CERT_NOT_IN_MANIFEST -> "certificate"
            UpdateVerifier.Problem.SIZE_MISMATCH, UpdateVerifier.Problem.HASH_MISMATCH -> "corrupt"
            UpdateVerifier.Problem.WRONG_PACKAGE, UpdateVerifier.Problem.NOT_AN_APK, UpdateVerifier.Problem.VERSION_MISMATCH -> "invalid"
            UpdateVerifier.Problem.NOT_NEWER -> "not_newer"
            UpdateVerifier.Problem.SDK_TOO_OLD -> "sdk"
        }

        /** Khmer (or English) text for an error code of the update state. */
        fun errorText(ctx: Context, code: String): String = ctx.getString(when (code) {
            "migration" -> R.string.update_err_migration
            "certificate", "invalid" -> R.string.update_err_certificate
            "corrupt" -> R.string.update_err_corrupt
            "allow_source" -> R.string.update_err_allow_source
            "cancelled" -> R.string.update_err_cancelled
            "manifest" -> R.string.update_err_manifest
            "sdk" -> R.string.update_err_sdk
            "network" -> R.string.update_err_network
            else -> R.string.update_err_failed
        })
    }
}

/** Receives PackageInstaller's session status (not exported; only Android's installer sends to it via our PendingIntent). */
class InstallResultReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) = Updater.get(context).onInstallStatus(intent)
}
