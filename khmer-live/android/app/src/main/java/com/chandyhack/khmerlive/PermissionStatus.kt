package com.chandyhack.khmerlive

import android.Manifest
import android.app.Activity
import android.app.AlertDialog
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.hardware.SensorPrivacyManager
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import android.webkit.WebView
import com.chandyhack.khmerlive.meeting.MeetingService
import com.chandyhack.khmerlive.web.BridgeJson
import com.chandyhack.khmerlive.web.PermissionGate

/**
 * Reads the REAL Android permission state (3.3.2) for the web page, the diagnostics and the native
 * screens, and opens the right settings page. Nothing here is cached: every call asks Android.
 */
object PermissionStatus {
    private const val TAG = "KhmerLivePerm"

    fun granted(ctx: Context, permission: String): Boolean = ctx.checkSelfPermission(permission) == PackageManager.PERMISSION_GRANTED

    fun state(ctx: Context, prefs: Prefs, permission: String): PermissionGate.State {
        val g = granted(ctx, permission)
        if (g && prefs.permBlocked(permission)) prefs.setPermBlocked(permission, false) // allowed in Settings meanwhile
        return PermissionGate.state(g, prefs.permAsked(permission), !g && prefs.permBlocked(permission))
    }

    /**
     * Records the outcome of one Android permission dialog (or of the refusal Android gave without
     * showing one). Returns the permissions that are now blocked, i.e. only Settings can allow them.
     */
    fun noteResult(activity: Activity, prefs: Prefs, permissions: List<String>, elapsedMs: Long): List<String> {
        val blocked = ArrayList<String>()
        for (p in permissions) {
            val g = granted(activity, p)
            prefs.setPermAsked(p)
            val b = PermissionGate.isBlocked(g, activity.shouldShowRequestPermissionRationale(p), elapsedMs)
            prefs.setPermBlocked(p, b)
            if (b) blocked.add(p)
            Log.i(TAG, "result ${p.substringAfterLast('.')} granted=$g blocked=$b after ${elapsedMs}ms") // names and states only
        }
        return blocked
    }

    fun label(ctx: Context, permission: String): String = ctx.getString(when (permission) {
        Manifest.permission.RECORD_AUDIO -> R.string.perm_name_microphone
        Manifest.permission.CAMERA -> R.string.perm_name_camera
        else -> R.string.perm_name_notifications
    })

    fun snapshot(ctx: Context, prefs: Prefs, lastWebRequest: String, multiWindow: Boolean): BridgeJson.Permissions {
        val notifications = if (Build.VERSION.SDK_INT >= 33) state(ctx, prefs, Manifest.permission.POST_NOTIFICATIONS).wire
        else if (ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled()) "not_needed" else "denied"
        val s = AppState.snapshot
        val webView = try { WebView.getCurrentWebViewPackage()?.let { "${it.packageName} ${it.versionName}" } ?: "" } catch (_: Exception) { "" }
        return BridgeJson.Permissions(
            microphone = state(ctx, prefs, Manifest.permission.RECORD_AUDIO).wire,
            camera = state(ctx, prefs, Manifest.permission.CAMERA).wire,
            notifications = notifications,
            overlay = Settings.canDrawOverlays(ctx),
            micSwitchExists = Build.VERSION.SDK_INT >= 31 && try {
                ctx.getSystemService(SensorPrivacyManager::class.java)?.supportsSensorToggle(SensorPrivacyManager.Sensors.MICROPHONE) == true
            } catch (_: Exception) { false },
            micMuted = try { ctx.getSystemService(AudioManager::class.java).isMicrophoneMute } catch (_: Exception) { false },
            captureActive = s.running && s.source == "media",
            mediaService = s.running,
            meetingService = MeetingService.running,
            webView = webView,
            device = "${Build.MANUFACTURER} ${Build.MODEL}",
            sdk = Build.VERSION.SDK_INT,
            multiWindow = multiWindow,
            lastWebRequest = lastWebRequest,
        )
    }

    /** 3.5.2: what the phone is, and what could stop Live Media. Asked from Android every time. */
    fun device(ctx: Context, versionName: String, versionCode: Int, originOk: Boolean): BridgeJson.Device {
        val s = AppState.snapshot
        val pm = ctx.getSystemService(android.os.PowerManager::class.java)
        val am = ctx.getSystemService(android.app.ActivityManager::class.java)
        return BridgeJson.Device(
            manufacturer = Build.MANUFACTURER.orEmpty(), brand = Build.BRAND.orEmpty(), model = Build.MODEL.orEmpty(),
            release = Build.VERSION.RELEASE.orEmpty(), sdk = Build.VERSION.SDK_INT, versionName = versionName, versionCode = versionCode,
            webView = try { WebView.getCurrentWebViewPackage()?.let { "${it.packageName} ${it.versionName}" } ?: "" } catch (_: Exception) { "" },
            captureSupported = com.chandyhack.khmerlive.core.DeviceFacts.captureSupported(Build.VERSION.SDK_INT),
            consent = if (s.running && s.source == "media") "granted" else com.chandyhack.khmerlive.core.LiveMetrics.consent,
            captureActive = s.running && s.source == "media", serviceRunning = s.running,
            batteryExempt = try { pm?.isIgnoringBatteryOptimizations(ctx.packageName) == true } catch (_: Exception) { false },
            backgroundRestricted = try { am?.isBackgroundRestricted == true } catch (_: Exception) { false },
            notificationsOn = try { ctx.getSystemService(NotificationManager::class.java).areNotificationsEnabled() } catch (_: Exception) { true },
            overlay = Settings.canDrawOverlays(ctx), originOk = originOk,
        )
    }

    /** 4.1.1: what Android reports about battery restrictions for this app (read only). */
    fun power(ctx: Context): BridgeJson.Power {
        val pm = ctx.getSystemService(android.os.PowerManager::class.java)
        val am = ctx.getSystemService(android.app.ActivityManager::class.java)
        val bucket = try {
            when (ctx.getSystemService(android.app.usage.UsageStatsManager::class.java)?.appStandbyBucket) {
                android.app.usage.UsageStatsManager.STANDBY_BUCKET_ACTIVE -> "active"
                android.app.usage.UsageStatsManager.STANDBY_BUCKET_WORKING_SET -> "working_set"
                android.app.usage.UsageStatsManager.STANDBY_BUCKET_FREQUENT -> "frequent"
                android.app.usage.UsageStatsManager.STANDBY_BUCKET_RARE -> "rare"
                android.app.usage.UsageStatsManager.STANDBY_BUCKET_RESTRICTED -> "restricted"
                null -> ""
                else -> "other"
            }
        } catch (_: Exception) { "" }
        return BridgeJson.Power(
            ignoringOptimizations = try { pm?.isIgnoringBatteryOptimizations(ctx.packageName) == true } catch (_: Exception) { false },
            powerSave = try { pm?.isPowerSaveMode == true } catch (_: Exception) { false },
            backgroundRestricted = try { am?.isBackgroundRestricted == true } catch (_: Exception) { false },
            standbyBucket = bucket,
        )
    }

    /** "app" → this app's own page (Permissions are one tap away), "overlay", "notifications". */
    fun openSettings(activity: Activity, page: String) {
        val pkg = Uri.fromParts("package", activity.packageName, null)
        val intent = when (page) {
            "overlay" -> Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, pkg)
            "notifications" -> Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, activity.packageName)
            // the system list of battery-optimisation exemptions (no special permission needed to open it)
            "battery" -> Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
            else -> Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)
        }
        try { activity.startActivity(intent) } catch (_: Exception) {
            try { activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, pkg)) } catch (_: Exception) { }
        }
    }

    /**
     * Shown only when Android itself no longer asks: names the exact permission and offers the settings
     * page. Never shown for a permission that is already granted.
     */
    fun blockedDialog(activity: Activity, permission: String) {
        if (activity.isFinishing || granted(activity, permission)) return
        val name = label(activity, permission)
        AlertDialog.Builder(activity)
            .setTitle(activity.getString(R.string.perm_blocked_title, name))
            .setMessage(activity.getString(R.string.perm_blocked_text, name))
            .setPositiveButton(R.string.perm_open_settings) { _, _ -> openSettings(activity, "app") }
            .setNegativeButton(R.string.cancel, null)
            .show()
    }
}
