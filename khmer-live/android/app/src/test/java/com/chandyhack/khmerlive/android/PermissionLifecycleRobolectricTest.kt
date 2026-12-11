package com.chandyhack.khmerlive.android

import android.Manifest
import android.app.Application
import android.content.res.Configuration
import android.net.Uri
import android.os.Looper
import android.provider.Settings
import android.webkit.PermissionRequest
import android.webkit.WebView
import com.chandyhack.khmerlive.PermissionStatus
import com.chandyhack.khmerlive.Prefs
import com.chandyhack.khmerlive.R
import com.chandyhack.khmerlive.web.PermissionGate
import com.chandyhack.khmerlive.web.WebActivity
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.annotation.Config
import org.robolectric.shadows.ShadowAlertDialog
import org.robolectric.shadows.ShadowSystemClock
import java.time.Duration

/**
 * 3.3.2: the Android permission life cycle of the main screen, driven through the real WebActivity
 * under Robolectric (a simulated Android, NOT a phone): the page asks for the microphone, Android
 * answers, the user changes it in Settings, the activity is recreated, the device is folded.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PermissionLifecycleRobolectricTest {
    private val app: Application get() = RuntimeEnvironment.getApplication()
    private val mic = Manifest.permission.RECORD_AUDIO

    private class FakeRequest(private val res: Array<String>, private val from: String = "https://live.chandyhack.com/") : PermissionRequest() {
        var granted: Array<String>? = null
        var denied = false
        override fun getOrigin(): Uri = Uri.parse(from)
        override fun getResources(): Array<String> = res
        override fun grant(resources: Array<String>) { granted = resources }
        override fun deny() { denied = true }
    }

    private lateinit var controller: ActivityController<WebActivity>
    private lateinit var activity: WebActivity

    @Before fun setUp() {
        app.getSharedPreferences("settings", android.content.Context.MODE_PRIVATE).edit().clear().commit()
        shadowOf(app).denyPermissions(mic, Manifest.permission.CAMERA)
        controller = Robolectric.buildActivity(WebActivity::class.java).setup()
        activity = controller.get()
    }

    private fun idle() = shadowOf(Looper.getMainLooper()).idle()
    private fun webView(): WebView = activity.findViewById<android.view.ViewGroup>(R.id.webHolder).getChildAt(0) as WebView
    private fun pageAsks(vararg res: String = arrayOf(PermissionGate.RES_AUDIO), from: String = "https://live.chandyhack.com/"): FakeRequest {
        val r = FakeRequest(arrayOf(*res), from)
        shadowOf(webView()).webChromeClient!!.onPermissionRequest(r)
        idle()
        return r
    }
    /** Android's answer arrives after [afterMs] (a person needs seconds; "no dialog shown" is instant). */
    private fun androidAnswers(afterMs: Long) {
        ShadowSystemClock.advanceBy(Duration.ofMillis(afterMs))
        val asked = shadowOf(activity).lastRequestedPermission
        // what Android's own delivery does before calling the activity: the request is over, another may start.
        // (Without this the simulated Android answers the NEXT request "refused" at once — the very collision 3.3.2 removes.)
        org.robolectric.util.ReflectionHelpers.setField(android.app.Activity::class.java, activity, "mHasCurrentPermissionsRequest", false)
        activity.onRequestPermissionsResult(asked.requestCode, asked.requestedPermissions, IntArray(asked.requestedPermissions.size) { -1 })
        idle()
    }
    private fun status() = JSONObject(activity.permissionsJson())

    @Test fun grantedInTheDialog_thePageGetsTheMicrophoneAtOnce() {
        val r = pageAsks()
        assertEquals(listOf(mic), shadowOf(activity).lastRequestedPermission.requestedPermissions.toList())
        assertNull("no answer before Android answered", r.granted); assertFalse(r.denied)
        shadowOf(app).grantPermissions(mic)
        androidAnswers(3000)
        assertEquals(listOf(PermissionGate.RES_AUDIO), r.granted!!.toList())
        assertEquals("granted", status().getString("microphone"))
    }

    @Test fun deniedInTheDialog_isNotCalledBlocked_andAndroidIsAskedAgainNextTime() {
        val r = pageAsks()
        androidAnswers(3000) // the user read the dialog and pressed "Don't allow"
        assertTrue(r.denied)
        assertEquals("denied", status().getString("microphone"))
        assertNull("no 'go to Settings' dialog for an ordinary refusal", ShadowAlertDialog.getLatestAlertDialog())
        val again = pageAsks()
        assertFalse("the second try asks Android again instead of refusing by itself", again.denied)
    }

    @Test fun permanentlyDenied_thenAllowedInSettings_worksOnReturnWithoutRestart() {
        val r = pageAsks()
        androidAnswers(20) // Android refused at once, without a dialog: only Settings can allow it now
        assertTrue(r.denied)
        assertEquals("blocked", status().getString("microphone"))
        assertNotNull("the dialog that names the permission and offers Settings", ShadowAlertDialog.getLatestAlertDialog())

        // the user allows the microphone in Settings and comes back
        shadowOf(app).grantPermissions(mic)
        controller.pause().resume()
        idle()
        assertEquals("the real state is read again on return", "granted", status().getString("microphone"))
        assertFalse("the old 'blocked' memory is gone", Prefs(app).permBlocked(mic))
        val next = pageAsks()
        assertEquals("the page gets the microphone immediately, no dialog, no restart", listOf(PermissionGate.RES_AUDIO), next.granted!!.toList())
        assertEquals("granted", status().getString("lastWebRequest"))
    }

    @Test fun twoRequestsAtTheSameTime_doNotRefuseTheMicrophone() {
        // 3.3.1: starting a meeting asked for notifications and the page asked for the microphone at the same moment
        activity.startMeeting("t"); idle()
        val r = pageAsks()
        assertEquals("only the first dialog is on screen", listOf(Manifest.permission.POST_NOTIFICATIONS), shadowOf(activity).lastRequestedPermission.requestedPermissions.toList())
        assertFalse("the microphone request waits instead of being refused", r.denied)
        androidAnswers(2000) // notifications answered
        assertEquals(listOf(mic), shadowOf(activity).lastRequestedPermission.requestedPermissions.toList())
        shadowOf(app).grantPermissions(mic)
        androidAnswers(2000)
        assertEquals(listOf(PermissionGate.RES_AUDIO), r.granted!!.toList())
    }

    @Test fun foldingOrRotating_keepsTheActivityAndThePermissionState() {
        shadowOf(app).grantPermissions(mic)
        val before = webView()
        val folded = Configuration(activity.resources.configuration).apply { screenWidthDp = 344; screenHeightDp = 882; smallestScreenWidthDp = 344; orientation = Configuration.ORIENTATION_PORTRAIT }
        controller.configurationChange(folded); idle()
        val unfolded = Configuration(folded).apply { screenWidthDp = 884; screenHeightDp = 1104; smallestScreenWidthDp = 884; orientation = Configuration.ORIENTATION_LANDSCAPE }
        controller.configurationChange(unfolded); idle()
        assertTrue("the same activity and the same WebView survive fold/unfold", controller.get() === activity && webView() === before)
        assertEquals(listOf(PermissionGate.RES_AUDIO), pageAsks().granted!!.toList())
    }

    @Test fun afterTheActivityIsRecreated_theRealStateIsUsed() {
        val r = pageAsks(); androidAnswers(20)
        assertTrue(r.denied)
        shadowOf(app).grantPermissions(mic)
        controller.recreate(); activity = controller.get(); idle()
        assertEquals("granted", status().getString("microphone"))
        assertEquals(listOf(PermissionGate.RES_AUDIO), pageAsks().granted!!.toList())
    }

    @Test fun cameraIsAskedOnlyWhenThePageWantsTheCamera_andAMissingCameraDoesNotBlockTheMicrophone() {
        assertNull("nothing is asked when the app starts", shadowOf(activity).lastRequestedPermission)
        shadowOf(app).grantPermissions(mic)
        val audioOnly = pageAsks()
        assertEquals(listOf(PermissionGate.RES_AUDIO), audioOnly.granted!!.toList())
        assertNull("the camera was never requested for a microphone request", shadowOf(activity).lastRequestedPermission)
        val cam = pageAsks(PermissionGate.RES_VIDEO)
        assertEquals(listOf(Manifest.permission.CAMERA), shadowOf(activity).lastRequestedPermission.requestedPermissions.toList())
        androidAnswers(2500)
        assertTrue(cam.denied)
        assertEquals("the microphone still works", listOf(PermissionGate.RES_AUDIO), pageAsks().granted!!.toList())
    }

    @Test fun anotherOriginNeverGetsTheMicrophone() {
        shadowOf(app).grantPermissions(mic)
        assertTrue(pageAsks(from = "https://evil.example/").denied)
        assertEquals("refused_origin", status().getString("lastWebRequest"))
    }

    @Test fun openSettingsGoesToThisAppsOwnPage() {
        PermissionStatus.openSettings(activity, "app")
        val i = shadowOf(activity).nextStartedActivity
        assertEquals(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, i.action)
        assertEquals("package:" + activity.packageName, i.dataString)
    }

    @Test fun theStatusReportHasNoSecrets() {
        val keys = status().keys().asSequence().toSet()
        assertEquals(setOf("bridge", "microphone", "camera", "notifications", "overlay", "micSwitchExists", "micMuted", "captureActive",
            "mediaService", "meetingService", "webView", "device", "sdk", "multiWindow", "lastWebRequest"), keys)
    }
}
