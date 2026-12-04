package com.chandyhack.khmerlive.web

import org.json.JSONArray
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.util.Base64

class ShareStoreTest {
    @get:Rule val tmp = TemporaryFolder()

    @Test fun addReadInChunksAndRelease() {
        val dir = tmp.newFolder("shares")
        val store = ShareStore(dir, maxChunk = 4)
        val data = "សួស្តី hello".toByteArray()
        val item = store.add("text", "../../etc/passwd", "text/plain", data.inputStream())
        assertEquals("passwd", item.name) // path parts stripped
        assertEquals(data.size.toLong(), item.size)
        val j = JSONArray(store.pendingJson()).getJSONObject(0)
        assertEquals(item.id, j.getString("id")); assertEquals("text", j.getString("type")); assertEquals(data.size, j.getInt("size"))
        // chunks of at most maxChunk bytes; reading past the end gives ""
        val out = java.io.ByteArrayOutputStream()
        var off = 0
        while (true) { val b = store.read(item.id, off.toLong(), 1000); if (b.isEmpty()) break; val bytes = Base64.getDecoder().decode(b); assertTrue(bytes.size <= 4); out.write(bytes); off += bytes.size }
        assertEquals(String(data), String(out.toByteArray()))
        assertEquals("", store.read("nope", 0, 10))
        store.release(item.id)
        assertEquals(0, store.pending().size)
        assertFalse(File(dir, item.id).exists())
    }

    @Test fun tooLargeIsRejectedAndNothingIsLeftBehind() {
        val dir = tmp.newFolder("shares")
        val store = ShareStore(dir, maxBytes = 10)
        try { store.add("audio", "v.ogg", "audio/ogg", ByteArray(11).inputStream()); fail() } catch (_: ShareStore.TooLarge) { }
        try { store.add("audio", "v.ogg", "audio/ogg", ByteArray(1).inputStream(), declaredSize = 100); fail() } catch (_: ShareStore.TooLarge) { }
        assertEquals(0, store.pending().size)
        assertEquals(emptyList<String>(), dir.listFiles()!!.map { it.name }.filter { it != ShareStore.INDEX })
    }

    @Test fun survivesARestartAndExpires() {
        val dir = tmp.newFolder("shares")
        var now = 1000L
        val a = ShareStore(dir, clock = { now })
        val item = a.add("image", "", "image/png", ByteArray(5).inputStream())
        assertEquals("shared-image.png", item.name)
        assertEquals(listOf(item.id), ShareStore(dir, clock = { now }).pending().map { it.id })
        now += 25 * 3600_000L
        assertEquals(0, ShareStore(dir, clock = { now }).pending().size)
    }

    @Test fun releaseIgnoresPathTricks() {
        val dir = tmp.newFolder("shares")
        val outside = File(dir.parentFile, "keep.txt").apply { writeText("x") }
        ShareStore(dir).release("../keep.txt")
        assertTrue(outside.exists())
    }

    @Test fun acceptedTypes() {
        assertEquals("image", ShareStore.typeOf("image/jpeg"))
        assertEquals("audio", ShareStore.typeOf("audio/ogg; codecs=opus"))
        assertEquals("audio", ShareStore.typeOf("application/ogg"))
        assertEquals("audio", ShareStore.typeOf("audio/mp4"))
        assertEquals("text", ShareStore.typeOf("text/plain"))
        assertNull(ShareStore.typeOf("application/pdf"))
        assertNull(ShareStore.typeOf("text/html"))
        assertNull(ShareStore.typeOf(null))
    }
}
