package com.chandyhack.khmerlive.android

import android.app.Activity
import android.os.Looper
import com.chandyhack.khmerlive.AppState
import com.chandyhack.khmerlive.Status
import com.chandyhack.khmerlive.WaveformView
import org.junit.After
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.util.concurrent.TimeUnit

/** 4.1: the waveform reads the voice level only while a session runs (Robolectric, a simulated Android — not a phone). */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class WaveformViewRobolectricTest {
    @After fun tearDown() { AppState.sessionEnded(); shadowOf(Looper.getMainLooper()).idle() }

    @Test fun noTickingWhileIdleOnlyWhileASessionRuns() {
        AppState.sessionEnded(); shadowOf(Looper.getMainLooper()).idle()
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val wave = WaveformView(activity)
        activity.setContentView(wave)
        shadowOf(Looper.getMainLooper()).idle()
        assertFalse("idle: nothing scheduled", wave.ticking)
        shadowOf(Looper.getMainLooper()).idleFor(2, TimeUnit.SECONDS)
        assertFalse(wave.ticking)

        AppState.update { it.copy(status = Status.LISTENING) }
        shadowOf(Looper.getMainLooper()).idleFor(200, TimeUnit.MILLISECONDS)
        assertTrue("running: the level is read", wave.ticking)

        AppState.sessionEnded()
        shadowOf(Looper.getMainLooper()).idleFor(200, TimeUnit.MILLISECONDS)
        assertFalse("ended: stops by itself", wave.ticking)
    }
}
