package com.chandyhack.khmerlive.core

import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter

/**
 * Which message explains a refusal from the server. Every known code has its own message; an
 * unknown one gets a neutral "the service had a problem" — never "free allowance used up", which
 * would be a false statement (CLAUDE.md rule 12).
 */
object ErrorMessages {
    enum class Key { UNAUTHORIZED, FREE_EXHAUSTED, LIMIT_REACHED, NOT_APPROVED, HTTPS, UNAVAILABLE, SERVICE_RETRYING, SERVICE_STOPPED }

    /** [stopping] = the session ends with this message (otherwise it keeps trying). */
    fun key(e: ApiException, stopping: Boolean = true): Key = when {
        e.unauthorized -> Key.UNAUTHORIZED
        e.code == "free_exhausted" -> Key.FREE_EXHAUSTED
        e.code == "limit_reached" -> Key.LIMIT_REACHED
        e.code == "not_approved" -> Key.NOT_APPROVED
        e.code == "https_required" -> Key.HTTPS
        e.code == "provider_unavailable" -> Key.UNAVAILABLE
        stopping -> Key.SERVICE_STOPPED
        else -> Key.SERVICE_RETRYING
    }

    /** Only the allowance messages carry the reset time. */
    fun showsReset(k: Key): Boolean = k == Key.FREE_EXHAUSTED || k == Key.LIMIT_REACHED

    /** A refusal that is worth trying again after a short wait (rate limit, server trouble). */
    fun retryable(e: ApiException): Boolean = !e.fatal && (e.temporary || e.status == 429 || e.status in 500..599)
}

/**
 * How often a request is repeated after a non-fatal refusal (429 / 5xx) or a dropped connection.
 *  - translate (text only): at most [translateRetries] more tries, waiting what the server asked
 *    (Retry-After) but never more than [maxWaitMs];
 *  - transcribe (audio): a recording is sent at most twice in total, and the second time only after a
 *    dropped connection. A refusal by the server (429 / 5xx) is not repeated at once: the pipeline
 *    treats it as an outage and probes again after its back-off (audio costs free allowance).
 */
class RetryPolicy(
    val translateRetries: Int = 2,
    val transcribeSends: Int = 2,
    val maxWaitMs: Long = 10_000,
    val baseDelayMs: Long = 800,
) {
    /**
     * Wait before retry number [retry] (1-based) of a translation that failed with [e], or null for
     * "do not retry". IOExceptions (dropped connection, cut stream) are retried once.
     */
    fun translateDelay(e: Exception, retry: Int): Long? = when {
        e is ApiException && ErrorMessages.retryable(e) && retry <= translateRetries -> waitFor(e, retry)
        e is java.io.IOException && retry <= 1 -> baseDelayMs
        else -> null
    }

    /** Wait before sending the same recording again ([sentSoFar] sends already made), or null. */
    fun transcribeDelay(e: Exception, sentSoFar: Int): Long? = when {
        sentSoFar >= transcribeSends -> null
        e is java.io.IOException -> baseDelayMs
        else -> null
    }

    private fun waitFor(e: ApiException, retry: Int): Long =
        if (e.retryAfterMs > 0) e.retryAfterMs.coerceAtMost(maxWaitMs) else (baseDelayMs * retry).coerceAtMost(maxWaitMs)
}

object RetryAfter {
    /** Retry-After as milliseconds: delta-seconds or an HTTP date; 0 when absent or unreadable. */
    fun parseMs(value: String?, nowMs: Long = System.currentTimeMillis()): Long {
        val v = value?.trim().orEmpty()
        if (v.isEmpty()) return 0
        v.toLongOrNull()?.let { return if (it > 0) minOf(it, 86_400L) * 1000 else 0 }
        return try {
            val at = ZonedDateTime.parse(v, DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli()
            maxOf(0, at - nowMs)
        } catch (_: Exception) { 0 }
    }
}
