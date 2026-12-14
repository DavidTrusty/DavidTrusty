package com.chandyhack.chandydocument

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.graphics.Bitmap
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionConfig
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.DisplayMetrics
import android.view.WindowManager
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.app.ServiceCompat
import androidx.core.graphics.createBitmap
import java.io.ByteArrayOutputStream

/**
 * "Ask Chandy AI about the screen": the fallback for apps whose text-selection menu has no "Ask Chandy AI".
 *
 * Only the user starts it, from the Quick Settings tile. Android shows its own consent screen every time. One picture is
 * taken, the capture stops at once, and the picture is held in this app's memory (SharedFiles, 15 minutes). It opens
 * in the assistant, where they crop it and the Khmer OCR reads it. It is never uploaded unless they ask a question.
 * There is no continuous capture, no clipboard reading and no accessibility service. Windows that an app protects
 * (FLAG_SECURE: banking, passwords, DRM) come out black: that is Android's rule and it is not bypassed.
 *
 * This invisible activity stays on top during the capture (it draws nothing), so the picture shows the app they were
 * reading. It then opens the assistant in the same separate task, so closing the assistant returns to that app.
 */
class CaptureActivity : ComponentActivity() {
    private val consent = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r ->
        val data = r.data
        if (r.resultCode != RESULT_OK || data == null) { finish(); return@registerForActivityResult }
        CaptureService.listener = { token -> onCaptured(token) }
        CaptureService.start(this, r.resultCode, data)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // touches pass through to nothing important; the window is transparent and has no content
        window.addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE)
        if (savedInstanceState != null) { finish(); return }          // never resume an old, half-finished capture
        val mpm = getSystemService(MediaProjectionManager::class.java)
        val ask = if (Build.VERSION.SDK_INT >= 34) mpm.createScreenCaptureIntent(MediaProjectionConfig.createConfigForDefaultDisplay())
                  else mpm.createScreenCaptureIntent()
        try { consent.launch(ask) } catch (_: Exception) { fail() }
    }

    private fun onCaptured(token: String?) {
        CaptureService.listener = null
        if (isFinishing || isDestroyed) return
        if (token == null) { fail(); return }
        startActivity(Intent(this, AssistantActivity::class.java).setAction(AssistantActivity.ACTION_SCREEN).putExtra(AssistantActivity.EXTRA_TOKEN, token))
        finish()
        overrideTransitionNone()
    }

    private fun fail() { Toast.makeText(this, R.string.capture_failed, Toast.LENGTH_SHORT).show(); finish() }

    @Suppress("DEPRECATION")
    private fun overrideTransitionNone() {
        if (Build.VERSION.SDK_INT >= 34) overrideActivityTransition(OVERRIDE_TRANSITION_CLOSE, 0, 0) else overridePendingTransition(0, 0)
    }

    override fun onDestroy() { if (CaptureService.listener != null && isFinishing) CaptureService.listener = null; super.onDestroy() }
}

/**
 * Takes exactly one picture through Android's MediaProjection and stops. Android requires this to run as a
 * foreground service of type "mediaProjection" while the capture lasts (normally about one second, at most four).
 */
class CaptureService : Service() {
    companion object {
        private const val CHANNEL = "capture"
        private const val NOTE_ID = 42
        @Volatile var listener: ((String?) -> Unit)? = null

        fun start(ctx: Context, code: Int, data: Intent) {
            val i = Intent(ctx, CaptureService::class.java).putExtra("code", code).putExtra("data", data)
            ctx.startForegroundService(i)
        }
    }

    private val main = Handler(Looper.getMainLooper())
    private var projection: MediaProjection? = null
    private var display: VirtualDisplay? = null
    private var reader: ImageReader? = null
    private var done = false

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        goForeground()
        val code = intent?.getIntExtra("code", 0) ?: 0
        @Suppress("DEPRECATION")
        val data: Intent? = if (Build.VERSION.SDK_INT >= 33) intent?.getParcelableExtra("data", Intent::class.java) else intent?.getParcelableExtra("data")
        if (data == null) { finishWith(null); return START_NOT_STICKY }
        try {
            val mpm = getSystemService(MediaProjectionManager::class.java)
            val p = mpm.getMediaProjection(code, data) ?: run { note("no projection"); finishWith(null); return START_NOT_STICKY }
            projection = p
            p.registerCallback(object : MediaProjection.Callback() { override fun onStop() { if (!done) { note("stopped by Android"); finishWith(null) } } }, main)
            // let Android's consent window and the Quick Settings panel finish closing before the picture is taken
            main.postDelayed({ capture() }, 700)
        } catch (e: Exception) { note("projection: " + e.javaClass.simpleName); finishWith(null) }
        return START_NOT_STICKY
    }

    private fun goForeground() {
        val nm = getSystemService(NotificationManager::class.java)
        if (nm.getNotificationChannel(CHANNEL) == null)
            nm.createNotificationChannel(NotificationChannel(CHANNEL, getString(R.string.capture_channel), NotificationManager.IMPORTANCE_LOW))
        val note = Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_tile).setContentTitle(getString(R.string.capture_note)).setOngoing(true).build()
        ServiceCompat.startForeground(this, NOTE_ID, note, if (Build.VERSION.SDK_INT >= 29) ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION else 0)
    }

    private fun capture() {
        val p = projection ?: return finishWith(null)
        try {
            val m = screen()
            val r = ImageReader.newInstance(m.widthPixels, m.heightPixels, PixelFormat.RGBA_8888, 2)
            reader = r
            // wait for Android to deliver the first frame (slow phones can take a while), at most 4 seconds
            r.setOnImageAvailableListener({ rd -> take(rd) }, main)
            main.postDelayed({ if (!done) { note("no frame"); finishWith(null) } }, 4000)
            display = p.createVirtualDisplay("ChandyCapture", m.widthPixels, m.heightPixels, m.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, r.surface, null, main)
        } catch (e: Exception) { note("start: " + e.javaClass.simpleName); finishWith(null) }
    }

    /** Turn the first frame into a JPEG held in memory, then stop at once. */
    private fun take(rd: ImageReader) {
        if (done) return
        val img = try { rd.acquireLatestImage() } catch (_: Exception) { null } ?: return
        val token = try {
            val plane = img.planes[0]
            val w = img.width; val h = img.height
            val rowPx = plane.rowStride / plane.pixelStride
            val full = createBitmap(rowPx, h)
            full.copyPixelsFromBuffer(plane.buffer)
            val bmp = if (rowPx != w) Bitmap.createBitmap(full, 0, 0, w, h) else full
            val out = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.JPEG, 90, out)
            if (bmp !== full) bmp.recycle(); full.recycle()
            SharedFiles.put(out.toByteArray(), "image/jpeg", "screen.jpg")
        } catch (e: Exception) { note("convert: " + e.javaClass.simpleName); null } finally { img.close() }
        finishWith(token)
    }

    /** A short reason in the system log when a capture fails (never any screen content). */
    private fun note(reason: String) { android.util.Log.w("ChandyCapture", reason) }

    private fun screen(): DisplayMetrics {
        val wm = getSystemService(WindowManager::class.java)
        val m = DisplayMetrics()
        if (Build.VERSION.SDK_INT >= 30) {
            val b = wm.maximumWindowMetrics.bounds
            m.widthPixels = b.width(); m.heightPixels = b.height(); m.densityDpi = resources.displayMetrics.densityDpi
        } else {
            @Suppress("DEPRECATION") wm.defaultDisplay.getRealMetrics(m)
        }
        return m
    }

    /** Stop everything at once (the projection ends here) and hand the picture to the waiting window. */
    private fun finishWith(token: String?) {
        if (done) return
        done = true
        try { display?.release() } catch (_: Exception) {}
        try { reader?.close() } catch (_: Exception) {}
        try { projection?.stop() } catch (_: Exception) {}
        display = null; reader = null; projection = null
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
        val l = listener
        main.post { l?.invoke(token) }
    }

    override fun onDestroy() { if (!done) finishWith(null); super.onDestroy() }
}
