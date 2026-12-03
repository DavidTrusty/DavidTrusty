package com.chandyhack.khmerlive.core

/**
 * Collects what the phone must report to api/usage.php: listening time, and the characters sent to
 * Azure's voice directly (the server cannot see those; its free monthly allowance is counted from
 * these reports). A report that fails is kept and sent with the next one.
 */
class UsageMeter {
    private var listenSeconds = 0.0
    private var azureTtsChars = 0

    @Synchronized fun addListen(seconds: Double) { listenSeconds += seconds }
    @Synchronized fun addAzureChars(n: Int) { azureTtsChars += n }

    /** Calls [send] with the pending amounts; if it throws they stay pending. Returns true when something was sent. */
    fun flush(send: (listenSeconds: Double, azureTtsChars: Int) -> Unit): Boolean {
        val l: Double; val c: Int
        synchronized(this) {
            if (listenSeconds <= 0.0 && azureTtsChars <= 0) return false
            l = listenSeconds; c = azureTtsChars; listenSeconds = 0.0; azureTtsChars = 0
        }
        return try { send(l, c); true } catch (e: Exception) {
            synchronized(this) { listenSeconds += l; azureTtsChars += c }
            false
        }
    }
}
