package com.chandyhack.khmerlive.android

import android.app.Notification
import android.content.Context
import com.chandyhack.khmerlive.Notifications
import com.chandyhack.khmerlive.R
import com.chandyhack.khmerlive.Status
import com.chandyhack.khmerlive.TranslateService
import com.chandyhack.khmerlive.web.WebActivity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** Robolectric: what the notifications contain (Khmer resources, actions, accent colour, channels). */
@RunWith(RobolectricTestRunner::class)
@Config(qualifiers = "km")
class NotificationsRobolectricTest {
    private val ctx: Context = RuntimeEnvironment.getApplication()

    private fun actions(n: Notification) = n.actions?.map { it.title.toString() } ?: emptyList()
    private fun targetAction(a: Notification.Action) = shadowOf(a.actionIntent).savedIntent.action

    @Test fun liveMediaNotification() {
        Notifications.channels(ctx)
        val n = Notifications.media(ctx, Status.LISTENING, "សួស្តី", overlayHidden = false)
        assertEquals(Notifications.CH_RUN, n.channelId)
        assertEquals("កំពុងស្តាប់", n.extras.getString(Notification.EXTRA_TITLE))
        assertEquals("សួស្តី", n.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
        assertEquals(listOf("ផ្អាក", "និយាយម្តងទៀត", "រំលង", "បញ្ឈប់ការបកប្រែ"), actions(n))
        assertEquals(listOf(TranslateService.ACTION_PAUSE, TranslateService.ACTION_REPLAY, TranslateService.ACTION_SKIP, TranslateService.ACTION_STOP), n.actions.map { targetAction(it) })
        assertEquals(ctx.getColor(R.color.steel_strong), n.color)
        assertTrue(n.flags and Notification.FLAG_ONGOING_EVENT != 0)
    }

    @Test fun pausedNotificationOffersResumeAndStop() {
        val n = Notifications.media(ctx, Status.PAUSED, "", overlayHidden = true)
        assertEquals(listOf("បន្ត", "បញ្ឈប់ការបកប្រែ"), actions(n))
        assertEquals("ប៊ូតុងអណ្តែតត្រូវបានលាក់", n.extras.getCharSequence(Notification.EXTRA_SUB_TEXT).toString())
    }

    @Test fun meetingNotificationStopsThroughTheWebApp() {
        val n = Notifications.meeting(ctx, "ប្រជុំប្រចាំខែ", 1000)
        assertEquals(Notifications.CH_MEETING, n.channelId)
        assertEquals("កំពុងកត់ត្រាកិច្ចប្រជុំ", n.extras.getString(Notification.EXTRA_TITLE))
        assertEquals("ប្រជុំប្រចាំខែ", n.extras.getCharSequence(Notification.EXTRA_TEXT).toString())
        val stop = n.actions.single()
        assertEquals("បញ្ឈប់", stop.title.toString())
        val i = shadowOf(stop.actionIntent).savedIntent
        assertEquals(WebActivity.ACTION_STOP_MEETING, i.action)
        assertEquals(WebActivity::class.java.name, i.component?.className)
    }

    @Test fun updateNotification() {
        val n = Notifications.update(ctx, "3.0.1", "កែលម្អ")
        assertEquals(Notifications.CH_UPDATE, n.channelId)
        assertEquals("ការធ្វើបច្ចុប្បន្នភាព", n.extras.getString(Notification.EXTRA_TITLE))
        assertEquals(WebActivity.ACTION_SHOW_UPDATE, shadowOf(n.contentIntent).savedIntent.action)
    }
}
