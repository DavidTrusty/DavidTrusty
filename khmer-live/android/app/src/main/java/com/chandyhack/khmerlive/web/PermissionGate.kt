package com.chandyhack.khmerlive.web

/**
 * The rules for Android runtime permissions asked for by the web page (microphone, camera) or by a
 * native screen. Pure Kotlin, unit-tested (3.3.2).
 *
 * Why this exists: before 3.3.2 a refused request was always reported as "allow it in Settings",
 * including when Android never showed its dialog (two requests at the same time), and nothing told
 * the page when the permission changed afterwards.
 */
object PermissionGate {
    const val RES_AUDIO = "android.webkit.resource.AUDIO_CAPTURE"
    const val RES_VIDEO = "android.webkit.resource.VIDEO_CAPTURE"
    const val RECORD_AUDIO = "android.permission.RECORD_AUDIO"
    const val CAMERA = "android.permission.CAMERA"
    const val POST_NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS"

    /** A refusal that arrives faster than a person can tap means Android did not show its dialog. */
    const val INSTANT_MS = 450L

    fun androidPermission(resource: String): String? = when (resource) {
        RES_AUDIO -> RECORD_AUDIO
        RES_VIDEO -> CAMERA
        else -> null
    }

    sealed class Decision {
        /** everything needed is already granted: answer the page at once */
        data class Grant(val resources: List<String>) : Decision()
        /** show Android's dialog for these permissions, then call [afterResult] */
        data class Ask(val resources: List<String>, val permissions: List<String>) : Decision()
        data class Deny(val reason: String) : Decision()
    }

    /** What to do with a page's request for [resources]. [granted] reads the REAL Android state, every time. */
    fun decide(originOk: Boolean, resources: List<String>, granted: (String) -> Boolean): Decision {
        if (!originOk) return Decision.Deny("origin")
        val wanted = resources.filter { androidPermission(it) != null }.distinct()
        if (wanted.isEmpty()) return Decision.Deny("unsupported")
        val missing = wanted.mapNotNull { androidPermission(it) }.filter { !granted(it) }.distinct()
        return if (missing.isEmpty()) Decision.Grant(wanted) else Decision.Ask(wanted, missing)
    }

    /** After Android's dialog: the resources that may be handed to the page (a partial grant is honoured). */
    fun afterResult(resources: List<String>, granted: (String) -> Boolean): List<String> =
        resources.filter { r -> androidPermission(r)?.let(granted) == true }

    enum class State(val wire: String) { GRANTED("granted"), NOT_ASKED("not_asked"), DENIED("denied"), BLOCKED("blocked") }

    /**
     * [blocked] is remembered when Android refused without showing its dialog ([isBlocked]); it is
     * forgotten as soon as the permission is granted (in Settings or in a dialog).
     */
    fun state(granted: Boolean, asked: Boolean, blocked: Boolean): State = when {
        granted -> State.GRANTED
        blocked -> State.BLOCKED
        asked -> State.DENIED
        else -> State.NOT_ASKED
    }

    /**
     * True when a refusal means "Android will not ask any more, only Settings can change it":
     * still refused, no rationale to show, and the answer came back at once (no dialog was shown).
     * A dialog the user dismissed or answered "Don't allow" takes longer and is NOT blocked.
     */
    fun isBlocked(grantedNow: Boolean, shouldShowRationale: Boolean, elapsedMs: Long): Boolean =
        !grantedNow && !shouldShowRationale && elapsedMs in 0 until INSTANT_MS

    /**
     * Android accepts one permission request at a time; a second one made meanwhile is answered
     * "refused" at once without any dialog. This queue runs them one after the other.
     */
    class Queue(private val request: (List<String>) -> Unit) {
        private class Job(val permissions: List<String>, val done: () -> Unit)
        private val waiting = ArrayDeque<Job>()
        private var active: Job? = null

        val busy: Boolean get() = active != null

        fun ask(permissions: List<String>, done: () -> Unit) {
            waiting.addLast(Job(permissions, done))
            pump()
        }

        /** Call from onRequestPermissionsResult (also for an interrupted request with empty results). */
        fun finished() {
            val job = active ?: return
            active = null
            try { job.done() } finally { pump() }
        }

        private fun pump() {
            if (active != null) return
            val next = waiting.removeFirstOrNull() ?: return
            active = next
            request(next.permissions)
        }
    }
}
