package com.chandyhack.khmerlive.core

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File
import kotlin.math.pow

/**
 * 4.1 Prism Liquid Glass tokens of the native app: the values in res/values(-night)/colors.xml equal the web design
 * tokens, and every text colour passes WCAG AA (≥ 4.5:1) on the backgrounds it is used on, translucent glass included
 * (blended over the page as Android draws it).
 */
class PrismTokensTest {
    private fun res(path: String): File = listOf(File("src/main/res/$path"), File("app/src/main/res/$path")).first { it.isFile }

    private fun colors(dir: String): Map<String, String> =
        Regex("""<color name="([a-z_0-9]+)">#([0-9A-Fa-f]{6,8})</color>""").findAll(res("$dir/colors.xml").readText())
            .associate { it.groupValues[1] to it.groupValues[2].uppercase() }

    private val light = colors("values")
    private val dark = light + colors("values-night")

    private fun rgb(hex: String): IntArray { val h = hex.takeLast(6); return IntArray(3) { h.substring(it * 2, it * 2 + 2).toInt(16) } }
    private fun alphaOf(hex: String): Double = if (hex.length == 8) hex.substring(0, 2).toInt(16) / 255.0 else 1.0
    /** [top] (#AARRGGBB or #RRGGBB) drawn over the opaque [under] */
    private fun over(top: String, under: String): String {
        val a = alphaOf(top); val t = rgb(top); val u = rgb(under)
        return (0..2).joinToString("") { "%02X".format(Math.round(t[it] * a + u[it] * (1 - a)).toInt()) }
    }
    private fun lum(hex: String): Double = rgb(hex).map { it / 255.0 }.map { if (it <= 0.03928) it / 12.92 else ((it + 0.055) / 1.055).pow(2.4) }
        .let { 0.2126 * it[0] + 0.7152 * it[1] + 0.0722 * it[2] }
    private fun ratio(a: String, b: String): Double { val x = lum(a); val y = lum(b); return (maxOf(x, y) + 0.05) / (minOf(x, y) + 0.05) }
    private fun aa(name: String, fg: String, bg: String) = assertTrue("$name: #$fg on #$bg = ${"%.2f".format(ratio(fg, bg))}", ratio(fg, bg) >= 4.5)

    @Test fun tokensEqualTheWebDesign() {
        assertEquals("F0F5FF", light["bg"]); assertEquals("E6EEFF", light["page_top"]); assertEquals("101827", light["text"])
        assertEquals("4A5670", light["text2"]); assertEquals("8A94AB", light["faint"]); assertEquals("2F5BDB", light["accent"])
        assertEquals("CCFFFFFF", light["glass"]); assertEquals("24427BFF", light["glass_border"])
        assertEquals("3563E9", light["grad_start"]); assertEquals("7552E8", light["grad_end"]); assertEquals("FFFFFF", light["on_steel"])
        assertEquals("427BFF", light["st_blue"]); assertEquals("20D9CE", light["st_aqua"]); assertEquals("9370FF", light["st_violet"])
        assertEquals("5EE7F2", light["st_cyan"]); assertEquals("F5B547", light["st_amber"]); assertEquals("8A5B00", light["reconnect_text"]) // brief: #9A6400, darkened for AA (4.30:1 on #E6EEFF)
        assertEquals("0B1222", dark["page_top"]); assertEquals("101827", dark["page_bottom"]); assertEquals("D9172036", dark["glass"])
        assertEquals("1FFFFFFF", dark["glass_border"]); assertEquals("F0F5FF", dark["text"]); assertEquals("A9B4CC", dark["text2"])
        assertEquals("5A8BFF", dark["grad_start"]); assertEquals("A58BFF", dark["grad_end"]); assertEquals("101827", dark["on_steel"])
        assertEquals("6FE7DF", dark["accent"]); assertEquals("F5B547", dark["reconnect_text"])
    }

    @Test fun textPassesAaInBothAppearances() {
        for ((name, t) in listOf("light" to light, "dark" to dark)) {
            val page = t.getValue("bg"); val pageTop = t.getValue("page_top")
            val glass = over(t.getValue("glass"), pageTop) // a glass card at the top of the page (the lightest/darkest case)
            val glass2 = over(t.getValue("glass"), page)
            for (bg in listOf(page, pageTop, glass, glass2, t.getValue("surface"))) {
                aa("$name text", t.getValue("text"), bg); aa("$name text2", t.getValue("text2"), bg)
                aa("$name accent", t.getValue("accent"), bg); aa("$name steel_strong", t.getValue("steel_strong"), bg)
                aa("$name reconnect", t.getValue("reconnect_text"), bg)
                // state chips: a 14 % state tint (10 % for amber) on the glass
                for (st in listOf("st_blue", "st_aqua", "st_violet", "faint")) aa("$name chip $st", t.getValue("text"), over("24" + t.getValue(st).takeLast(6), bg))
                aa("$name amber chip", t.getValue("reconnect_text"), over("1A" + t.getValue("st_amber").takeLast(6), bg))
            }
            // primary pill: on_steel over both gradient ends; Stop: on_recording over red
            aa("$name primary start", t.getValue("on_steel"), t.getValue("grad_start"))
            aa("$name primary end", t.getValue("on_steel"), t.getValue("grad_end"))
            aa("$name stop", t.getValue("on_recording"), t.getValue("recording"))
        }
    }

    @Test fun floatingControllerAndSubtitlesAreReadable() {
        // the controller is Midnight glass in both appearances; checked over a white video frame (worst case)
        val ov = over(light.getValue("overlay_bg"), "FFFFFF")
        aa("controller text", light.getValue("overlay_text"), ov)
        aa("controller dim", light.getValue("overlay_text_dim"), ov)
        aa("controller amber", light.getValue("overlay_wait"), ov)
        // subtitle window at the default opacity (75 %) over a white and a black frame
        for (frame in listOf("FFFFFF", "000000")) {
            val d = SubtitleLook.of("dark", 75, false); val l = SubtitleLook.of("light", 75, false)
            fun hex(c: Int) = "%08X".format(c)
            aa("dark subtitle on $frame", hex(d.text), over(hex(d.background), frame))
            aa("dark original on $frame", hex(d.original), over(hex(d.background), frame))
            aa("light subtitle on $frame", hex(l.text), over(hex(l.background), frame))
            aa("light original on $frame", hex(l.original), over(hex(l.background), frame))
        }
    }
}
