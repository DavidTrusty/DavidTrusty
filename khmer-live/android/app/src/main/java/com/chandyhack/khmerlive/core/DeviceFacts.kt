package com.chandyhack.khmerlive.core

/**
 * Facts about the phone that decide whether Live Media (internal audio capture) can work and stay
 * running (3.5.2). Pure: unit-tested. NOTHING here switches a feature on or off by manufacturer —
 * capture depends only on the Android version. The manufacturer is used for one thing: showing the
 * right battery / background instructions, because some systems stop background apps more eagerly.
 */
object DeviceFacts {
    /** AudioPlaybackCapture exists from Android 10 (API 29). The app's minSdk is 29, so this is true on every phone it installs on. */
    const val CAPTURE_MIN_SDK = 29

    fun captureSupported(sdk: Int): Boolean = sdk >= CAPTURE_MIN_SDK

    /**
     * Family of the system software, from Build.MANUFACTURER and Build.BRAND:
     * xiaomi (Xiaomi, Redmi, POCO — MIUI / HyperOS), oppo (OPPO, realme, OnePlus — ColorOS / OxygenOS),
     * vivo (vivo, iQOO), huawei (Huawei, Honor), transsion (Tecno, Infinix, itel), samsung, google, other.
     */
    fun family(manufacturer: String?, brand: String?): String {
        val s = "${manufacturer.orEmpty()} ${brand.orEmpty()}".lowercase()
        return when {
            Regex("xiaomi|redmi|poco|blackshark").containsMatchIn(s) -> "xiaomi"
            Regex("oppo|realme|oneplus").containsMatchIn(s) -> "oppo"
            Regex("vivo|iqoo").containsMatchIn(s) -> "vivo"
            Regex("huawei|honor").containsMatchIn(s) -> "huawei"
            Regex("tecno|infinix|itel|transsion").containsMatchIn(s) -> "transsion"
            s.contains("samsung") -> "samsung"
            s.contains("google") -> "google"
            else -> "other"
        }
    }

    /** Systems known for stopping background apps unless the user exempts them. A hint for instructions, never a gate. */
    fun strictBackground(family: String): Boolean = family in setOf("xiaomi", "oppo", "vivo", "huawei", "transsion")

    /**
     * Why Live Media could be stopped in the background, most important first; empty = nothing found.
     * "background_restricted": the user (or the system) restricted this app's background use.
     * "battery_optimised": not exempt from battery optimisation — only reported on strict systems, where it matters.
     * "notifications_off": the foreground-service notification cannot be shown (Android 13+ still runs the service).
     */
    fun backgroundRisks(family: String, batteryExempt: Boolean, backgroundRestricted: Boolean, notificationsOn: Boolean): List<String> = buildList {
        if (backgroundRestricted) add("background_restricted")
        if (!batteryExempt && strictBackground(family)) add("battery_optimised")
        if (!notificationsOn) add("notifications_off")
    }
}
