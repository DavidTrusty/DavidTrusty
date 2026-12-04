package com.chandyhack.khmerlive.meeting

import android.Manifest
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.util.Log
import com.chandyhack.khmerlive.Notifications
import com.chandyhack.khmerlive.Prefs
import java.util.concurrent.CopyOnWriteArraySet

/**
 * Keeps the app process — and with it the WebView that records the meeting — running while the
 * father uses other apps or the screen is off. Foreground service of type "microphone" with the
 * Khmer notification "កំពុងកត់ត្រាកិច្ចប្រជុំ" and a Stop action (which opens the app and tells the
 * web app, so it ends the meeting properly and saves the document).
 *
 * The microphone itself is opened by the web app (getUserMedia inside the WebView, which Chromium
 * runs with this app's identity); this service only gives Android the reason to let it continue in
 * the background (Android 9+ silences the microphone of background apps without one). A partial wake
 * lock (max 6 h) keeps the processor running for the uploads while the screen is off.
 * What is verified and what is assumed: docs/ANDROID_APP.md "Meetings in the background".
 */
class MeetingService : Service() {
    private var wake: PowerManager.WakeLock? = null

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Prefs.localized(base))
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            ACTION_START -> begin(intent.getStringExtra(EXTRA_TITLE).orEmpty())
            else -> { finish(); return START_NOT_STICKY }
        }
        return START_NOT_STICKY // after a crash the web app decides; a restarted service without its page would be misleading
    }

    private fun begin(title: String) {
        Notifications.channels(this)
        val n = Notifications.meeting(this, title, startedAt.takeIf { running } ?: System.currentTimeMillis().also { startedAt = it })
        try {
            if (Build.VERSION.SDK_INT >= 30 && checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED)
                startForeground(Notifications.ID_MEETING, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
            else startForeground(Notifications.ID_MEETING, n)
        } catch (e: Exception) {
            Log.w("KhmerLive", "meeting service could not start", e)
            setRunning(false); stopSelf(); return
        }
        if (wake == null) wake = getSystemService(PowerManager::class.java).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "KhmerLive:meeting").apply {
            setReferenceCounted(false); acquire(6 * 3600_000L)
        }
        setRunning(true)
    }

    private fun finish() {
        try { stopForeground(STOP_FOREGROUND_REMOVE) } catch (_: Exception) { }
        stopSelf()
    }

    override fun onDestroy() {
        try { wake?.release() } catch (_: Exception) { }
        wake = null
        setRunning(false)
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "com.chandyhack.khmerlive.MEETING_START"
        const val ACTION_STOP = "com.chandyhack.khmerlive.MEETING_STOP"
        const val EXTRA_TITLE = "title"

        @Volatile var running = false
            private set
        private var startedAt = 0L
        private val listeners = CopyOnWriteArraySet<(Boolean) -> Unit>()

        fun listen(l: (Boolean) -> Unit) { listeners.add(l) }
        fun unlisten(l: (Boolean) -> Unit) { listeners.remove(l) }
        private fun setRunning(r: Boolean) { if (running != r) { running = r; listeners.forEach { it(r) } } }

        /** From the visible app only (Android does not allow starting a microphone service from the background). */
        fun start(ctx: Context, title: String) {
            ctx.startForegroundService(Intent(ctx, MeetingService::class.java).setAction(ACTION_START).putExtra(EXTRA_TITLE, title))
        }

        fun stop(ctx: Context) {
            if (!running) return
            try { ctx.startService(Intent(ctx, MeetingService::class.java).setAction(ACTION_STOP)) } catch (_: Exception) { ctx.stopService(Intent(ctx, MeetingService::class.java)) }
        }
    }
}
