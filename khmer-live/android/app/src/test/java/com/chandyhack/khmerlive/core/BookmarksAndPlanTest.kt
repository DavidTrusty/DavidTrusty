package com.chandyhack.khmerlive.core

import com.chandyhack.khmerlive.core.NotificationPlan.Action.*
import org.json.JSONArray
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class BookmarksAndPlanTest {
    @Test fun bookmarksAreTakenOnceAndBounded() {
        val b = Bookmarks(max = 3)
        for (i in 1..5) b.add(Bookmarks.Mark(i.toLong(), "ខ្មែរ $i", "src $i", "en"))
        assertEquals(3, b.count())
        val taken = b.take()
        assertEquals(listOf(3L, 4L, 5L), taken.map { it.timeMs })
        assertEquals(0, b.count())
        val j = JSONArray(Bookmarks.toJson(taken))
        assertEquals("ខ្មែរ 3", j.getJSONObject(0).getString("khmer"))
        assertEquals("src 3", j.getJSONObject(0).getString("source"))
    }

    @Test fun notificationButtons() {
        assertEquals(emptyList<Any>(), NotificationPlan.of(false, false, false).actions)
        val active = NotificationPlan.of(true, false, true)
        assertEquals(listOf(PAUSE, REPLAY, SKIP, STOP), active.actions)
        assertArrayEquals(intArrayOf(0, 2, 3), active.compact)
        assertEquals(listOf(PAUSE, SKIP, STOP), NotificationPlan.of(true, false, false).actions)
        val paused = NotificationPlan.of(true, true, true)
        assertEquals(listOf(RESUME, STOP), paused.actions)
        assertArrayEquals(intArrayOf(0, 1), paused.compact)
    }
}
