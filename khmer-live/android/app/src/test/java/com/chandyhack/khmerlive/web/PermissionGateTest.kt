package com.chandyhack.khmerlive.web

import com.chandyhack.khmerlive.web.PermissionGate.Decision
import com.chandyhack.khmerlive.web.PermissionGate.State
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 3.3.2: the permission rules. Pure JVM. */
class PermissionGateTest {
    private val audio = listOf(PermissionGate.RES_AUDIO)

    @Test fun grantedPermissionIsHandedOverWithoutAnyDialog() =
        assertEquals(Decision.Grant(audio), PermissionGate.decide(true, audio) { true })

    @Test fun missingPermissionAsksAndroidForExactlyThatOne() {
        val both = listOf(PermissionGate.RES_AUDIO, PermissionGate.RES_VIDEO)
        val d = PermissionGate.decide(true, both) { it == PermissionGate.CAMERA }
        assertEquals(Decision.Ask(both, listOf(PermissionGate.RECORD_AUDIO)), d)
    }

    @Test fun otherOriginsAndOtherResourcesAreRefused() {
        assertEquals(Decision.Deny("origin"), PermissionGate.decide(false, audio) { true })
        assertEquals(Decision.Deny("unsupported"), PermissionGate.decide(true, listOf("android.webkit.resource.MIDI_SYSEX")) { true })
    }

    @Test fun aPartialGrantIsHonoured() {
        val both = listOf(PermissionGate.RES_AUDIO, PermissionGate.RES_VIDEO)
        assertEquals(audio, PermissionGate.afterResult(both) { it == PermissionGate.RECORD_AUDIO })
        assertTrue(PermissionGate.afterResult(both) { false }.isEmpty())
    }

    @Test fun theStateFollowsTheRealGrantNotTheMemory() {
        assertEquals(State.GRANTED, PermissionGate.state(granted = true, asked = true, blocked = true)) // allowed in Settings: old "blocked" memory is ignored
        assertEquals(State.NOT_ASKED, PermissionGate.state(granted = false, asked = false, blocked = false))
        assertEquals(State.DENIED, PermissionGate.state(granted = false, asked = true, blocked = false))
        assertEquals(State.BLOCKED, PermissionGate.state(granted = false, asked = true, blocked = true))
    }

    @Test fun blockedOnlyWhenAndroidRefusedWithoutShowingItsDialog() {
        assertTrue(PermissionGate.isBlocked(grantedNow = false, shouldShowRationale = false, elapsedMs = 40))
        assertFalse("the user read the dialog and said no", PermissionGate.isBlocked(false, false, 2500))
        assertFalse("Android would still ask", PermissionGate.isBlocked(false, true, 40))
        assertFalse(PermissionGate.isBlocked(true, false, 40))
    }

    /** The 3.3.1 bug: two requests at once → Android refuses the second without a dialog. */
    @Test fun requestsRunOneAfterTheOther() {
        val shown = ArrayList<List<String>>()
        val done = ArrayList<String>()
        val q = PermissionGate.Queue { shown.add(it) }
        q.ask(listOf(PermissionGate.POST_NOTIFICATIONS)) { done.add("notifications") }
        q.ask(listOf(PermissionGate.RECORD_AUDIO)) { done.add("microphone") }
        assertEquals("only one dialog is requested at a time", listOf(listOf(PermissionGate.POST_NOTIFICATIONS)), shown)
        q.finished()
        assertEquals(listOf("notifications"), done)
        assertEquals(listOf(listOf(PermissionGate.POST_NOTIFICATIONS), listOf(PermissionGate.RECORD_AUDIO)), shown)
        q.finished()
        assertEquals(listOf("notifications", "microphone"), done)
        assertFalse(q.busy)
        q.finished() // a stray result changes nothing
        assertEquals(2, done.size)
    }

    @Test fun aRequestMadeFromInsideAResultIsQueuedToo() {
        val shown = ArrayList<List<String>>()
        lateinit var q: PermissionGate.Queue
        q = PermissionGate.Queue { shown.add(it) }
        q.ask(listOf("a")) { q.ask(listOf("b")) { } }
        q.finished()
        assertEquals(listOf(listOf("a"), listOf("b")), shown)
    }
}
