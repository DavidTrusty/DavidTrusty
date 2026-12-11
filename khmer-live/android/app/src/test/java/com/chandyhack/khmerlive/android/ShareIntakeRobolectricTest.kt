package com.chandyhack.khmerlive.android

import android.content.Context
import android.content.Intent
import android.net.Uri
import com.chandyhack.khmerlive.web.ShareIntake
import com.chandyhack.khmerlive.web.ShareStore
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf

/** Robolectric: share intents → pending list; only deliberately shared content:// items of accepted types. */
@RunWith(RobolectricTestRunner::class)
class ShareIntakeRobolectricTest {
    @get:Rule val tmp = TemporaryFolder()
    private lateinit var ctx: Context
    private lateinit var store: ShareStore
    private lateinit var intake: ShareIntake

    @Before fun setUp() {
        ctx = RuntimeEnvironment.getApplication()
        store = ShareStore(tmp.newFolder("s"), maxBytes = 1000)
        intake = ShareIntake(ctx, store)
    }

    private fun send(uri: Uri, type: String) = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri)

    @Test fun telegramVoiceMessage() {
        val uri = Uri.parse("content://org.telegram.messenger.provider/media/voice.ogg")
        shadowOf(ctx.contentResolver).registerInputStream(uri, ByteArray(300) { 7 }.inputStream())
        val r = intake.ingest(send(uri, "audio/ogg"))
        assertEquals(1, r.items.size); assertEquals(emptyList<Any>(), r.problems)
        assertEquals("audio", r.items[0].type); assertEquals(300L, r.items[0].size)
        assertEquals(1, store.pending().size)
    }

    @Test fun screenshots() {
        val a = Uri.parse("content://media/external/images/1"); val b = Uri.parse("content://media/external/images/2")
        shadowOf(ctx.contentResolver).registerInputStream(a, ByteArray(10).inputStream())
        shadowOf(ctx.contentResolver).registerInputStream(b, ByteArray(20).inputStream())
        val i = Intent(Intent.ACTION_SEND_MULTIPLE).setType("image/png").putParcelableArrayListExtra(Intent.EXTRA_STREAM, arrayListOf(a, b))
        val r = intake.ingest(i)
        assertEquals(listOf("image", "image"), r.items.map { it.type })
    }

    @Test fun plainText() {
        val r = intake.ingest(Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, "Hello សួស្តី"))
        assertEquals("text", r.items.single().type)
    }

    @Test fun refusesFilePathsOwnProviderTooLargeAndOtherTypes() {
        assertEquals(listOf(ShareIntake.Problem.UNSUPPORTED), intake.ingest(send(Uri.parse("file:///data/data/com.chandyhack.khmerlive/shared_prefs/secure.xml"), "image/png")).problems)
        assertEquals(listOf(ShareIntake.Problem.UNSUPPORTED), intake.ingest(send(Uri.parse("content://${ctx.packageName}.files/outgoing/x.png"), "image/png")).problems)
        val pdf = Uri.parse("content://x/doc.pdf")
        shadowOf(ctx.contentResolver).registerInputStream(pdf, ByteArray(5).inputStream())
        assertEquals(listOf(ShareIntake.Problem.UNSUPPORTED), intake.ingest(send(pdf, "application/pdf")).problems)
        val big = Uri.parse("content://x/big.m4a")
        shadowOf(ctx.contentResolver).registerInputStream(big, ByteArray(5000).inputStream())
        assertEquals(listOf(ShareIntake.Problem.TOO_LARGE), intake.ingest(send(big, "audio/mp4")).problems)
        assertEquals(0, store.pending().size)
    }
}
