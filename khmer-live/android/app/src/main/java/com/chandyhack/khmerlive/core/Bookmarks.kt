package com.chandyhack.khmerlive.core

import org.json.JSONArray
import org.json.JSONObject

/**
 * "Remember this moment" from the floating controller / notification: the time and the last
 * sentence (Khmer + the words heard). MEMORY ONLY (CLAUDE.md rule 5: no history unless opted in):
 * the web app takes them with the bridge method mediaBookmarks() and decides whether to save them;
 * taking empties the list. They are gone when the process ends. At most [max] are kept.
 */
class Bookmarks(private val max: Int = 200) {
    data class Mark(val timeMs: Long, val khmer: String, val source: String, val lang: String)

    private val list = ArrayList<Mark>()

    @Synchronized fun add(m: Mark) { list.add(m); while (list.size > max) list.removeAt(0) }
    @Synchronized fun count(): Int = list.size
    @Synchronized fun take(): List<Mark> { val out = list.toList(); list.clear(); return out }

    companion object {
        fun toJson(marks: List<Mark>): String = JSONArray().apply {
            for (m in marks) put(JSONObject().put("time", m.timeMs).put("khmer", m.khmer).put("source", m.source).put("lang", m.lang))
        }.toString()
    }
}
