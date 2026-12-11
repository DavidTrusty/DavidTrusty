package com.chandyhack.khmerlive.android

import android.app.Application
import android.content.Context
import android.view.View
import com.chandyhack.khmerlive.MediaActivity
import com.chandyhack.khmerlive.Prefs
import com.chandyhack.khmerlive.R
import com.chandyhack.khmerlive.TranslateService
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * 3.3.3: Live Media is the device's internal sound only. Runs the real MediaActivity under Robolectric
 * (a simulated Android, NOT a tablet): no real capture, no real sound.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class LiveMediaSourceRobolectricTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()

    @Before fun setUp() {
        app.getSharedPreferences("settings", Context.MODE_PRIVATE).edit().clear().commit()
    }

    @Test fun aSavedMicrophoneChoiceIsResetAndTheSourceChoiceIsGone() {
        Prefs(app).source = "mic" // what an installation of 3.3.2 or older may have saved
        val activity = Robolectric.buildActivity(MediaActivity::class.java).setup().get()
        assertEquals("media", Prefs(app).source)
        assertEquals(View.GONE, activity.findViewById<View>(R.id.sourceGroup).visibility)
        assertEquals(View.GONE, activity.findViewById<View>(R.id.sourceTitle).visibility)
        // pressing Start must never start the service on the microphone
        activity.findViewById<View>(R.id.startButton).performClick()
        val started = generateSequence { shadowOf(app).nextStartedService }.toList()
        assertFalse(started.any { it.getStringExtra(TranslateService.EXTRA_SOURCE) == "mic" })
    }

    @Test fun theMessagesNeverSuggestSwitchingToTheMicrophone() {
        val blocked = app.getString(R.string.hint_blocked)
        val failed = app.getString(R.string.m_capture_failed)
        // they say that the app does not switch to the microphone by itself, and name no "Microphone" source to switch to
        for (s in listOf(blocked, failed)) assertFalse(s, s.contains("«មីក្រូហ្វូន»") || s.contains("“Microphone”"))
        assertTrue(blocked.isNotBlank() && failed.isNotBlank())
    }
}
