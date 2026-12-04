package com.chandyhack.khmerlive.web

import android.app.Activity
import android.app.KeyguardManager
import android.content.Context
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.os.Build
import android.os.CancellationSignal

/**
 * Fingerprint / face (strong biometrics) or the phone's own PIN, pattern or password, through the
 * framework BiometricPrompt (Android 10+, no AndroidX). The app never sees the biometric data.
 */
object Biometrics {
    /** 'yes' | 'no_hardware' | 'none_enrolled' | 'unavailable' (bridge.ts canAuthenticate). */
    fun can(ctx: Context): String {
        val bm = ctx.getSystemService(BiometricManager::class.java) ?: return "unavailable"
        val r = if (Build.VERSION.SDK_INT >= 30) bm.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
        else @Suppress("DEPRECATION") bm.canAuthenticate()
        val secure = ctx.getSystemService(KeyguardManager::class.java)?.isDeviceSecure == true
        return when {
            r == BiometricManager.BIOMETRIC_SUCCESS -> "yes"
            // Android 10: canAuthenticate() only looks at biometrics; the screen lock can still be used
            Build.VERSION.SDK_INT < 30 && secure -> "yes"
            r == BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE -> "no_hardware"
            r == BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "none_enrolled"
            else -> "unavailable"
        }
    }

    fun authenticate(activity: Activity, title: String, done: (ok: Boolean, error: String) -> Unit) {
        val b = BiometricPrompt.Builder(activity).setTitle(title.take(80).ifBlank { "Khmer Live" })
        if (Build.VERSION.SDK_INT >= 30) b.setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL)
        else @Suppress("DEPRECATION") b.setDeviceCredentialAllowed(true)
        val prompt = try { b.build() } catch (e: Exception) { done(false, "unavailable"); return }
        var answered = false
        fun once(ok: Boolean, err: String) { if (!answered) { answered = true; done(ok, err) } }
        try {
            prompt.authenticate(CancellationSignal(), activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
                override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult?) = once(true, "")
                override fun onAuthenticationError(code: Int, msg: CharSequence?) = once(false, when (code) {
                    BiometricPrompt.BIOMETRIC_ERROR_USER_CANCELED, BiometricPrompt.BIOMETRIC_ERROR_CANCELED -> "cancelled"
                    BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT, BiometricPrompt.BIOMETRIC_ERROR_LOCKOUT_PERMANENT -> "lockout"
                    BiometricPrompt.BIOMETRIC_ERROR_NO_BIOMETRICS, BiometricPrompt.BIOMETRIC_ERROR_NO_DEVICE_CREDENTIAL -> "none_enrolled"
                    BiometricPrompt.BIOMETRIC_ERROR_HW_NOT_PRESENT, BiometricPrompt.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "no_hardware"
                    else -> "error_$code"
                })
                // a single failed attempt is not an answer: the prompt stays open for another try
                override fun onAuthenticationFailed() {}
            })
        } catch (e: Exception) { once(false, "unavailable") }
    }
}
