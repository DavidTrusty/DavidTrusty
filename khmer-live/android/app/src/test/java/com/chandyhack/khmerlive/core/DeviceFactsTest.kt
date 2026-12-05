package com.chandyhack.khmerlive.core

import org.junit.Assert.assertEquals
import org.junit.Test

/** 3.5.2: the maker never decides whether Live Media exists; it only selects the background instructions. */
class DeviceFactsTest {
    @Test fun captureDependsOnlyOnTheAndroidVersion() {
        assertEquals(false, DeviceFacts.captureSupported(28)); assertEquals(true, DeviceFacts.captureSupported(29)); assertEquals(true, DeviceFacts.captureSupported(36))
    }

    @Test fun familiesFromMakerAndBrand() {
        assertEquals("xiaomi", DeviceFacts.family("Xiaomi", "Xiaomi")); assertEquals("xiaomi", DeviceFacts.family("Xiaomi", "Redmi")); assertEquals("xiaomi", DeviceFacts.family("Xiaomi", "POCO"))
        assertEquals("oppo", DeviceFacts.family("OPPO", "OPPO")); assertEquals("oppo", DeviceFacts.family("realme", "realme")); assertEquals("oppo", DeviceFacts.family("OnePlus", "OnePlus"))
        assertEquals("vivo", DeviceFacts.family("vivo", "iQOO")); assertEquals("huawei", DeviceFacts.family("HONOR", "HONOR")); assertEquals("transsion", DeviceFacts.family("TECNO", "TECNO"))
        assertEquals("samsung", DeviceFacts.family("samsung", "samsung")); assertEquals("google", DeviceFacts.family("Google", "google"))
        assertEquals("other", DeviceFacts.family("HMD Global", "Nokia")); assertEquals("other", DeviceFacts.family(null, null))
    }

    @Test fun backgroundRisksAreHintsInOrderOfImportance() {
        assertEquals(listOf("background_restricted", "battery_optimised", "notifications_off"), DeviceFacts.backgroundRisks("xiaomi", false, true, false))
        assertEquals(emptyList<String>(), DeviceFacts.backgroundRisks("xiaomi", true, false, true))
        assertEquals(emptyList<String>(), DeviceFacts.backgroundRisks("google", false, false, true))
        assertEquals(listOf("battery_optimised"), DeviceFacts.backgroundRisks("oppo", false, false, true))
    }
}
