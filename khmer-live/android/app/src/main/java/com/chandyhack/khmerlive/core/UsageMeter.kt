package com.chandyhack.khmerlive.core

/**
 * Collects what the phone must report to api/usage.php: listening time, and the characters sent to
 * Azure's voice directly (the server cannot see those; its free monthly allowance is counted from
 * these reports). A report that fails is kept and sent with the next one. Counts only, never text.
 *
 * 4.2: Azure characters are kept per resource (`azureRes`, from token.php), plus the characters each voice provider
 * synthesised (`voiceChars`) and the number of provider switches (`voiceSwitches`).
 */
class UsageMeter {
    /** One usage.php request. Several Azure resources in one period = one report per resource (the first carries the rest). */
    data class Report(
        val listenSeconds: Double, val azureChars: Int, val azureRes: String?,
        val voiceChars: Map<String, Int> = emptyMap(), val switches: Int = 0,
    )

    private var listenSeconds = 0.0
    private val azure = LinkedHashMap<String, Int>()
    private val voice = LinkedHashMap<String, Int>()
    private var switches = 0

    @Synchronized fun addListen(seconds: Double) { listenSeconds += seconds }
    @Synchronized fun addAzureChars(n: Int, res: String = "") { if (n > 0) azure[res] = (azure[res] ?: 0) + n }
    @Synchronized fun addVoiceChars(provider: String, n: Int) { if (n > 0) voice[provider] = (voice[provider] ?: 0) + n }
    @Synchronized fun addSwitch() { switches++ }

    @Synchronized fun pendingVoiceChars(): Map<String, Int> = voice.toMap()

    /**
     * Calls [send] for each pending report; what fails stays pending (with everything not yet sent).
     * Returns true when something was sent.
     */
    fun flush(send: (Report) -> Unit): Boolean {
        val reports: List<Report>
        synchronized(this) {
            if (listenSeconds <= 0.0 && azure.isEmpty() && voice.isEmpty() && switches == 0) return false
            val res = azure.entries.toList()
            val first = res.firstOrNull()
            reports = listOf(Report(listenSeconds, first?.value ?: 0, first?.key?.ifEmpty { null }, voice.toMap(), switches)) +
                res.drop(1).map { Report(0.0, it.value, it.key.ifEmpty { null }) }
            listenSeconds = 0.0; azure.clear(); voice.clear(); switches = 0
        }
        var sent = false
        for ((i, r) in reports.withIndex()) {
            try { send(r); sent = true } catch (e: Exception) {
                synchronized(this) { reports.drop(i).forEach { add(it) } }
                return sent
            }
        }
        return sent
    }

    private fun add(r: Report) {
        listenSeconds += r.listenSeconds
        if (r.azureChars > 0) azure[r.azureRes ?: ""] = (azure[r.azureRes ?: ""] ?: 0) + r.azureChars
        r.voiceChars.forEach { (k, v) -> voice[k] = (voice[k] ?: 0) + v }
        switches += r.switches
    }
}
