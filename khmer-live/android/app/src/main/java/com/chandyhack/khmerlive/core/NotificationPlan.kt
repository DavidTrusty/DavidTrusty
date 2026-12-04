package com.chandyhack.khmerlive.core

/**
 * Which buttons the live-media notification carries, in which order, and which three stay visible
 * when it is collapsed. Pure, so it is unit-tested; the Android builder only draws it.
 */
object NotificationPlan {
    enum class Action { PAUSE, RESUME, REPLAY, SKIP, STOP }
    data class Plan(val actions: List<Action>, val compact: IntArray)

    /** [active] = listening or translating; [paused]; [canReplay] = a Khmer sentence exists. */
    fun of(running: Boolean, paused: Boolean, canReplay: Boolean): Plan {
        if (!running) return Plan(emptyList(), IntArray(0))
        val a = ArrayList<Action>()
        a.add(if (paused) Action.RESUME else Action.PAUSE)
        if (!paused && canReplay) a.add(Action.REPLAY)
        if (!paused) a.add(Action.SKIP)
        a.add(Action.STOP)
        // compact view: pause/resume, (skip or replay), stop
        val compact = when (a.size) { 1, 2, 3 -> IntArray(a.size) { it } else -> intArrayOf(0, a.indexOf(Action.SKIP), a.indexOf(Action.STOP)) }
        return Plan(a, compact)
    }
}
