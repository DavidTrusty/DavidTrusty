package com.chandyhack.khmerlive

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.drawable.Icon
import android.os.Build
import com.chandyhack.khmerlive.core.NotificationPlan
import com.chandyhack.khmerlive.web.WebActivity

/**
 * Every notification of the app, Hybrid Glass style: graphite/steel accent (never a neon colour),
 * Khmer text, the app's own monochrome icon. Built here so Robolectric tests can check them.
 */
object Notifications {
    const val CH_RUN = "translate"
    const val CH_INFO = "info"
    const val CH_MEETING = "meeting"
    const val CH_UPDATE = "update"

    const val ID_MEDIA = 1
    const val ID_STOPPED = 2
    const val ID_MEETING = 3
    const val ID_UPDATE = 4

    fun channels(ctx: Context) {
        val nm = ctx.getSystemService(NotificationManager::class.java) ?: return
        nm.createNotificationChannels(listOf(
            NotificationChannel(CH_RUN, ctx.getString(R.string.n_channel), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) },
            NotificationChannel(CH_INFO, ctx.getString(R.string.n_info_channel), NotificationManager.IMPORTANCE_DEFAULT),
            NotificationChannel(CH_MEETING, ctx.getString(R.string.n_meeting_channel), NotificationManager.IMPORTANCE_LOW).apply { setShowBadge(false) },
            NotificationChannel(CH_UPDATE, ctx.getString(R.string.n_update_channel), NotificationManager.IMPORTANCE_DEFAULT),
        ))
    }

    private fun accent(ctx: Context) = ctx.getColor(R.color.steel_strong)

    fun openWeb(ctx: Context, action: String? = null, req: Int = 0): PendingIntent = PendingIntent.getActivity(ctx, req,
        Intent(ctx, WebActivity::class.java).setAction(action ?: Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    fun openMedia(ctx: Context): PendingIntent = PendingIntent.getActivity(ctx, 0,
        Intent(ctx, MediaActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    private fun serviceAction(ctx: Context, action: String, req: Int): PendingIntent = PendingIntent.getService(ctx, req,
        Intent(ctx, TranslateService::class.java).setAction(action), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** The live-media notification: status, last Khmer sentence, Pause/Resume, Replay, Skip, Stop. */
    /** [note] (e.g. "headphones disconnected — paused") replaces the sentence line while it applies. */
    fun media(ctx: Context, st: Status, lastKhmer: String, overlayHidden: Boolean, note: String = ""): Notification {
        val running = st != Status.IDLE
        val paused = st == Status.PAUSED
        val plan = NotificationPlan.of(running, paused, lastKhmer.isNotEmpty())
        val b = Notification.Builder(ctx, CH_RUN)
            .setSmallIcon(R.drawable.ic_stat).setContentTitle(TranslateService.statusText(ctx, st))
            .setContentText(note.ifEmpty { lastKhmer.ifEmpty { ctx.getString(R.string.n_text) } })
            .setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false).setContentIntent(openMedia(ctx))
            .setCategory(Notification.CATEGORY_SERVICE).setColor(accent(ctx)).setVisibility(Notification.VISIBILITY_PUBLIC)
        if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE)
        for (a in plan.actions) {
            val (icon, label, action, req) = when (a) {
                NotificationPlan.Action.PAUSE -> Quad(R.drawable.ic_pause, R.string.pause, TranslateService.ACTION_PAUSE, 1)
                NotificationPlan.Action.RESUME -> Quad(R.drawable.ic_play, R.string.resume, TranslateService.ACTION_RESUME, 2)
                NotificationPlan.Action.REPLAY -> Quad(R.drawable.ic_replay, R.string.replay, TranslateService.ACTION_REPLAY, 4)
                NotificationPlan.Action.SKIP -> Quad(R.drawable.ic_skip, R.string.skip, TranslateService.ACTION_SKIP, 5)
                NotificationPlan.Action.STOP -> Quad(R.drawable.ic_stop, R.string.stop, TranslateService.ACTION_STOP, 3)
            }
            b.addAction(Notification.Action.Builder(Icon.createWithResource(ctx, icon), ctx.getString(label), serviceAction(ctx, action, req)).build())
        }
        // MediaStyle shows up to five buttons (three when collapsed). No MediaSession is attached:
        // this app does not play the video and must not take over the phone's media controls.
        if (plan.actions.isNotEmpty()) b.setStyle(Notification.MediaStyle().setShowActionsInCompactView(*plan.compact))
        if (overlayHidden) b.setSubText(ctx.getString(R.string.n_overlay_hidden))
        return b.build()
    }

    private data class Quad(val icon: Int, val label: Int, val action: String, val req: Int)

    /** Why the Khmer voice went quiet, for a listener who is in another app. */
    /**
     * Why the translation stopped. 3.6.1: when Android itself ended the screen sharing ([canContinue]), the
     * "Continue" action opens Live Media and asks Android's own sharing dialog again: the user still confirms it,
     * nothing is started without that consent.
     */
    fun stopped(ctx: Context, message: String, canContinue: Boolean = false): Notification = Notification.Builder(ctx, CH_INFO)
        .setSmallIcon(R.drawable.ic_stat).setContentTitle(ctx.getString(R.string.n_stopped_title)).setColor(accent(ctx))
        .setContentText(message).setStyle(Notification.BigTextStyle().bigText(message)).setAutoCancel(true)
        .setContentIntent(if (canContinue) continueMedia(ctx) else openMedia(ctx))
        .apply { if (canContinue) addAction(Notification.Action.Builder(Icon.createWithResource(ctx, R.drawable.ic_stat), ctx.getString(R.string.n_continue), continueMedia(ctx)).build()) }
        .build()

    private fun continueMedia(ctx: Context): PendingIntent = PendingIntent.getActivity(ctx, 9,
        Intent(ctx, MediaActivity::class.java).putExtra(MediaActivity.EXTRA_AUTOSTART, true).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_NEW_TASK),
        PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

    /** The meeting keeps recording in the web app while the father uses other apps. */
    fun meeting(ctx: Context, title: String, startedAt: Long): Notification {
        val stop = openWeb(ctx, WebActivity.ACTION_STOP_MEETING, 7)
        return Notification.Builder(ctx, CH_MEETING)
            .setSmallIcon(R.drawable.ic_mic).setColor(ctx.getColor(R.color.recording))
            .setContentTitle(ctx.getString(R.string.n_meeting_title))
            .setContentText(title.ifBlank { ctx.getString(R.string.n_meeting_text) })
            .setOngoing(true).setOnlyAlertOnce(true).setUsesChronometer(true).setWhen(startedAt).setShowWhen(true)
            .setCategory(Notification.CATEGORY_SERVICE).setContentIntent(openWeb(ctx, null, 6)).setVisibility(Notification.VISIBILITY_PUBLIC)
            .addAction(Notification.Action.Builder(Icon.createWithResource(ctx, R.drawable.ic_stop), ctx.getString(R.string.n_meeting_stop), stop).build())
            .apply { if (Build.VERSION.SDK_INT >= 31) setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE) }
            .build()
    }

    /** "ការធ្វើបច្ចុប្បន្នភាព": a newer version is published. Tapping opens the app's update card; nothing installs by itself. */
    fun update(ctx: Context, versionName: String, notes: String): Notification = Notification.Builder(ctx, CH_UPDATE)
        .setSmallIcon(R.drawable.ic_update).setColor(accent(ctx))
        .setContentTitle(ctx.getString(R.string.n_update_title)).setContentText(ctx.getString(R.string.update_available, versionName))
        .setStyle(Notification.BigTextStyle().bigText(ctx.getString(R.string.update_available, versionName) + if (notes.isNotBlank()) "\n$notes" else ""))
        .setAutoCancel(true).setContentIntent(openWeb(ctx, WebActivity.ACTION_SHOW_UPDATE, 8)).build()
}
