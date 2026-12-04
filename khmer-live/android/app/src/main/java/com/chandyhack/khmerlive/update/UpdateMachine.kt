package com.chandyhack.khmerlive.update

import org.json.JSONObject

/**
 * State of the updater as the web app sees it (UpdateInfo in app/src/native/bridge.ts). Pure,
 * unit-tested; the Android Updater drives it and emits 'update' events on every change.
 *
 *   idle ─check→ checking ─(newer)→ idle(available) ─start→ downloading → verifying → ready → installing
 *        any step can end in error (with a reason code); a new check or start leaves error.
 */
class UpdateMachine(private val current: Int, private val clock: () -> Long = System::currentTimeMillis) {
    enum class State(val wire: String) { IDLE("idle"), CHECKING("checking"), DOWNLOADING("downloading"), VERIFYING("verifying"), READY("ready"), INSTALLING("installing"), ERROR("error") }

    data class Snapshot(
        val state: State, val available: UpdateManifest?, val progress: Double, val error: String, val checkedAt: Long,
    )

    @Volatile var snapshot = Snapshot(State.IDLE, null, 0.0, "", 0)
        private set

    private val listeners = ArrayList<(Snapshot) -> Unit>()

    @Synchronized fun listen(l: (Snapshot) -> Unit) { listeners.add(l) }
    @Synchronized fun unlisten(l: (Snapshot) -> Unit) { listeners.remove(l) }

    private fun set(s: Snapshot) {
        val ls: List<(Snapshot) -> Unit>
        synchronized(this) { if (s == snapshot) return; snapshot = s; ls = listeners.toList() }
        ls.forEach { it(s) }
    }

    val busy: Boolean get() = snapshot.state in setOf(State.CHECKING, State.DOWNLOADING, State.VERIFYING, State.INSTALLING)

    /** At most every [intervalMs] automatically; [force] for "check now". */
    fun shouldCheck(lastCheckAt: Long, force: Boolean, intervalMs: Long = SIX_HOURS): Boolean =
        !busy && (force || lastCheckAt <= 0 || clock() - lastCheckAt >= intervalMs || clock() < lastCheckAt)

    @Synchronized
    fun beginCheck(): Boolean {
        if (busy) return false
        set(snapshot.copy(state = State.CHECKING, error = "", progress = 0.0)); return true
    }

    /** [m] = the manifest when it is an update for this phone, else null ("you are up to date"). */
    fun checked(m: UpdateManifest?) = set(Snapshot(State.IDLE, m, 0.0, "", clock()))

    @Synchronized
    fun beginDownload(): Boolean {
        val s = snapshot
        if (busy || s.available == null) return false
        set(s.copy(state = State.DOWNLOADING, progress = 0.0, error = "")); return true
    }

    fun progress(fraction: Double) {
        val s = snapshot
        if (s.state == State.DOWNLOADING) set(s.copy(progress = fraction.coerceIn(0.0, 1.0)))
    }

    fun verifying() = set(snapshot.copy(state = State.VERIFYING, progress = 1.0))
    fun ready() = set(snapshot.copy(state = State.READY, progress = 1.0))
    fun installing() = set(snapshot.copy(state = State.INSTALLING))
    /** Android's confirmation was cancelled or the install failed: back to "available" with a reason. */
    fun failed(code: String) = set(snapshot.copy(state = State.ERROR, error = code))

    /** UpdateInfo JSON of bridge.ts. */
    fun json(): String {
        val s = snapshot
        return JSONObject()
            .put("current", current)
            .put("available", s.available?.versionCode ?: JSONObject.NULL)
            .put("versionName", s.available?.versionName ?: JSONObject.NULL)
            .put("notesKm", s.available?.notesKm ?: "").put("notesEn", s.available?.notesEn ?: "")
            .put("state", s.state.wire).put("progress", s.progress).put("error", s.error)
            .toString()
    }

    companion object { const val SIX_HOURS = 6 * 3600_000L }
}
