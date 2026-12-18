package com.chandyhack.khmerlive.core

import java.io.IOException
import java.io.InterruptedIOException
import java.net.ConnectException
import java.net.NoRouteToHostException
import java.net.SocketException
import java.net.UnknownHostException
import javax.net.ssl.SSLException

/**
 * 4.1.1: WHY a request failed, so the listener is told the truth. Before 4.1.1 every failed recognition
 * (a provider's HTTP 500, a 502 from the server, a timeout, a PHP warning in place of JSON) was shown as
 * "No internet" seconds after Start while the phone was online. Kept identical to app/src/core/netCause.ts.
 *
 *  - OFFLINE: the phone has no working internet. Only said when Android reports no validated network AND
 *    the Khmer Live server's ping did not answer either (see [Reachability]).
 *  - UNREACHABLE: the network is there but the Khmer Live server could not be reached (DNS, refused,
 *    timeout, TLS). Never called "No internet".
 *  - SERVER: the Khmer Live server answered badly (5xx without a provider code, not JSON, cut stream).
 *  - PROVIDER: the free recognition / translation service failed or is cooling down after an error.
 *  - RATE_LIMIT: a free service's per-minute limit; it passes by itself.
 *  - QUOTA / AUTH / NOT_APPROVED / CONFIG: real stops (allowance used up for the day, signed out,
 *    not approved, not set up) — the only causes that end a session.
 */
enum class NetCause(val wire: String) {
    OFFLINE("offline"), UNREACHABLE("unreachable"), SERVER("server"), PROVIDER("provider"), RATE_LIMIT("rate_limit"),
    QUOTA("quota"), AUTH("auth"), NOT_APPROVED("not_approved"), CONFIG("config");

    /** Only these end a session (CLAUDE.md rule 24). Everything else is waited out. */
    val stops: Boolean get() = this == QUOTA || this == AUTH || this == NOT_APPROVED || this == CONFIG

    companion object {
        private val PROVIDER_CODES = setOf("stt_failed", "translate_failed", "provider_unavailable", "provider_error")

        /**
         * [networkValidated]: what Android says about the active network (null = unknown, e.g. in tests).
         * [serverReachable]: whether the server's ping answered just now (null = not checked).
         */
        fun classify(e: Throwable, networkValidated: Boolean? = null, serverReachable: Boolean? = null): NetCause = when (e) {
            is ApiException -> classifyApi(e)
            is BadAnswerException, is TranslateException -> SERVER
            is UnknownHostException, is ConnectException, is NoRouteToHostException, is InterruptedIOException, is SSLException, is SocketException ->
                connection(networkValidated, serverReachable)
            is IOException -> connection(networkValidated, serverReachable)
            else -> SERVER
        }

        /** A request that did not get an HTTP answer: no internet only when both checks say so. */
        fun connection(networkValidated: Boolean?, serverReachable: Boolean?): NetCause = when {
            serverReachable == true -> SERVER // the ping answers: this one request failed, not the connection
            networkValidated == false && serverReachable != true -> OFFLINE
            else -> UNREACHABLE
        }

        fun classifyApi(e: ApiException): NetCause = when {
            e.unauthorized -> AUTH
            e.code == "not_approved" -> NOT_APPROVED
            e.code == "https_required" -> CONFIG
            e.temporary -> RATE_LIMIT
            e.code == "free_exhausted" || e.code == "limit_reached" -> QUOTA
            e.status == 402 -> QUOTA
            // 4.1.1: the server says when a failed provider comes back: wait. Without a time it is "not set up".
            e.code == "provider_unavailable" -> if (e.retryAfterMs > 0 || e.resetAt > 0) PROVIDER else CONFIG
            e.serverCause == "provider_error" || e.code in PROVIDER_CODES -> PROVIDER
            e.status == 429 -> RATE_LIMIT
            else -> SERVER // 5xx, 4xx the app did not expect (bad request, method), http_xxx
        }

        /** How long to wait before trying again, as the server asked (Retry-After / resetAt), at most [ApiException.BRIEF_WAIT_MS]. */
        fun askedWaitMs(e: Throwable, nowMs: Long = System.currentTimeMillis()): Long {
            if (e !is ApiException) return 0
            val reset = if (e.resetAt > 0) e.resetAt * 1000 - nowMs else 0L
            return maxOf(e.retryAfterMs, reset).coerceIn(0L, ApiException.BRIEF_WAIT_MS)
        }
    }
}

/** The server answered 2xx but not with what the app expects (a PHP warning or a host's error page instead of JSON). */
class BadAnswerException(message: String) : IOException(message)

/**
 * 4.1.1: verified reachability. Android's VALIDATED flag (its own internet check) plus a lightweight GET of the
 * server's public ping.php, at most once per [minIntervalMs] (the answer is reused meanwhile), so a failing
 * request never costs more than one extra tiny request. No third-party host is contacted.
 */
class Reachability(
    private val validated: () -> Boolean?,
    private val ping: () -> Long?,
    private val clock: () -> Long = System::currentTimeMillis,
    private val minIntervalMs: Long = 10_000,
) {
    @Volatile var lastPingMs: Long? = null; private set
    @Volatile var lastReachable: Boolean? = null; private set
    @Volatile var checkedAt = 0L; private set
    private var checked = false

    /** Checks the server now unless it was checked within [minIntervalMs]. Call off the main thread. */
    @Synchronized fun serverReachable(force: Boolean = false): Boolean? {
        if (!force && checked && clock() - checkedAt < minIntervalMs) return lastReachable
        val ms = try { ping() } catch (_: Exception) { null }
        lastPingMs = ms; lastReachable = ms != null; checkedAt = clock(); checked = true
        return lastReachable
    }

    /** Forget the last answer (the network changed). */
    @Synchronized fun invalidate() { checked = false }

    fun networkValidated(): Boolean? = try { validated() } catch (_: Exception) { null }

    /** The cause of [e], with the two checks made only when they can change the answer (a request without an HTTP answer). */
    fun classify(e: Throwable): NetCause {
        if (e is ApiException || e is BadAnswerException || e is TranslateException || e !is IOException) return NetCause.classify(e)
        val net = networkValidated()
        return NetCause.classify(e, net, serverReachable())
    }
}
