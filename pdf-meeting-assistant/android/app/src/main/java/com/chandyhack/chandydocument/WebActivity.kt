package com.chandyhack.chandydocument

import android.Manifest
import android.annotation.SuppressLint
import android.content.ActivityNotFoundException
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Bundle
import android.speech.RecognizerIntent
import android.util.Base64
import android.view.View
import android.view.ViewGroup
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.core.content.ContextCompat
import androidx.core.net.toUri
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebSettingsCompat
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.util.concurrent.Executors

/**
 * Shared by the full app and the floating assistant: one WebView on https://chandyhack.com with the same storage as
 * every other ChandyDocument window in this app (cookies, encrypted library, settings). Signing in once in either
 * window signs in both; signing out in either removes access in both.
 *
 * The app adds no JavaScript interface object. The page talks to the app only through a WebMessageListener that
 * Android restricts to the origin https://chandyhack.com (main frame only), so no other site can use it.
 */
abstract class WebActivity : ComponentActivity() {
    protected lateinit var web: WebView
    protected var proxy: JavaScriptReplyProxy? = null       // the page's channel, kept to push messages (new text, events)
    private var speech: Speech? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingPermission: PermissionRequest? = null
    private var sttId: String? = null
    private var saveBytes: ByteArray? = null
    private val io = Executors.newSingleThreadExecutor()

    private val pickFiles = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r: ActivityResult ->
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(r.resultCode, r.data)); fileCallback = null
    }
    private val askPermissions = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { granted ->
        val req = pendingPermission ?: return@registerForActivityResult
        pendingPermission = null
        val ok = req.resources.filter { res ->
            when (res) {
                PermissionRequest.RESOURCE_VIDEO_CAPTURE -> granted[Manifest.permission.CAMERA] ?: has(Manifest.permission.CAMERA)
                PermissionRequest.RESOURCE_AUDIO_CAPTURE -> granted[Manifest.permission.RECORD_AUDIO] ?: has(Manifest.permission.RECORD_AUDIO)
                else -> false
            }
        }
        if (ok.isEmpty()) req.deny() else req.grant(ok.toTypedArray())
    }
    private val listen = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r: ActivityResult ->
        val id = sttId; sttId = null
        val text = r.data?.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS)?.firstOrNull()
        send(Protocol.reply(id, "stt") { o -> if (text != null) o.put("text", text.take(2000)) else o.put("error", "cancelled") })
    }
    private val saveAs = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { r: ActivityResult ->
        val bytes = saveBytes; saveBytes = null
        val uri = r.data?.data
        if (r.resultCode != RESULT_OK || uri == null || bytes == null) return@registerForActivityResult
        io.execute {
            val ok = try { contentResolver.openOutputStream(uri)?.use { it.write(bytes) }; true } catch (_: Exception) { false }
            runOnUiThread { toast(if (ok) R.string.save_done else R.string.save_failed) }
        }
    }

    /** First address to open. */
    abstract fun startUrl(): String
    /** Window requests from the page (assistant only). */
    open fun onWindow(op: String) {}
    /** "Close" from the page. */
    open fun onClosePage() { finish() }
    /** The assistant asks for the text it was opened with. */
    open fun onGetPayload(id: String?) { send(Protocol.reply(id, "payload")) }

    @SuppressLint("SetJavaScriptEnabled")
    protected fun createWeb(): WebView {
        val w = WebView(this)
        w.setBackgroundColor(Color.TRANSPARENT)
        w.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        val s = w.settings
        s.javaScriptEnabled = true
        s.domStorageEnabled = true
        s.databaseEnabled = true
        s.allowFileAccess = false
        s.allowContentAccess = false
        s.mediaPlaybackRequiresUserGesture = true
        s.setSupportMultipleWindows(false)
        s.javaScriptCanOpenWindowsAutomatically = false
        s.mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
        s.textZoom = 100                                  // the page has its own text-size controls
        s.userAgentString = s.userAgentString + " ChandyDocumentAndroid/" + BuildConfig.VERSION_NAME
        s.safeBrowsingEnabled = true
        if (WebViewFeature.isFeatureSupported(WebViewFeature.ALGORITHMIC_DARKENING)) WebSettingsCompat.setAlgorithmicDarkeningAllowed(s, false)
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, false)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)

        w.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, req: WebResourceRequest): Boolean {
                val url = req.url.toString()
                if (Protocol.isOwnSite(url)) return false
                if (req.url.scheme == "https" || req.url.scheme == "http" || req.url.scheme == "mailto" || req.url.scheme == "tel") openOutside(req.url)
                return true                                  // never load another site inside the app
            }
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? =
                if (Protocol.isOwnSite(req.url.toString())) SharedFiles.response(req.url.path) else null
            override fun onReceivedError(view: WebView, req: WebResourceRequest, err: WebResourceError) {
                if (req.isForMainFrame) showOffline()
            }
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                // the page's process was stopped by Android (memory): start again cleanly instead of crashing the app
                (view.parent as? ViewGroup)?.removeView(view); view.destroy()
                recreate(); return true
            }
        }
        w.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(v: WebView, cb: ValueCallback<Array<Uri>>, p: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null); fileCallback = cb
                return try { pickFiles.launch(p.createIntent()); true } catch (_: ActivityNotFoundException) { fileCallback = null; false }
            }
            override fun onPermissionRequest(req: PermissionRequest) {
                // camera (document scanner) and microphone (meeting recorder) — only for the app's own site, asked now
                if (!Protocol.allowedOrigin(req.origin.toString().trimEnd('/'))) { req.deny(); return }
                val need = req.resources.mapNotNull {
                    when (it) { PermissionRequest.RESOURCE_VIDEO_CAPTURE -> Manifest.permission.CAMERA; PermissionRequest.RESOURCE_AUDIO_CAPTURE -> Manifest.permission.RECORD_AUDIO; else -> null }
                }
                if (need.isEmpty()) { req.deny(); return }
                val missing = need.filter { !has(it) }
                if (missing.isEmpty()) { req.grant(req.resources.filter { it == PermissionRequest.RESOURCE_VIDEO_CAPTURE || it == PermissionRequest.RESOURCE_AUDIO_CAPTURE }.toTypedArray()); return }
                pendingPermission?.deny(); pendingPermission = req
                askPermissions.launch(missing.toTypedArray())
            }
        }
        w.setDownloadListener { url, _, _, _, _ -> if (url.startsWith("http")) openOutside(url.toUri()) }

        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) {
            WebViewCompat.addWebMessageListener(w, "ChandyNative", setOf(Protocol.ORIGIN)) { _: WebView, msg: WebMessageCompat, origin: Uri, isMainFrame: Boolean, reply: JavaScriptReplyProxy ->
                if (!isMainFrame || !Protocol.allowedOrigin(origin.toString().trimEnd('/'))) return@addWebMessageListener
                val m = Protocol.parse(msg.data) ?: return@addWebMessageListener
                proxy = reply
                onMessage(m)
            }
        }
        if (WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_BASIC_USAGE) && WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)) {
            ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(object : ServiceWorkerClientCompat() {
                override fun shouldInterceptRequest(req: WebResourceRequest): WebResourceResponse? =
                    if (Protocol.isOwnSite(req.url.toString())) SharedFiles.response(req.url.path) else null
            })
        }
        web = w
        return w
    }

    /** Send a message to the page (only over the channel the page itself opened). */
    protected fun send(json: String) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return
        runOnUiThread { try { proxy?.postMessage(json) } catch (_: Exception) { /* page gone */ } }
    }

    private fun onMessage(m: JSONObject) {
        val id = m.optString("id").takeIf { it.isNotEmpty() }
        when (m.optString("type")) {
            "getPayload" -> onGetPayload(id)
            "close" -> onClosePage()
            "window" -> onWindow(m.optString("op"))
            "openMain" -> { startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); if (this is AssistantActivity) finish() }
            "copy" -> {
                val cm = getSystemService(ClipboardManager::class.java)
                cm?.setPrimaryClip(ClipData.newPlainText("Chandy AI", m.optString("text").take(200_000)))
            }
            "share" -> {
                val text = listOf(m.optString("text"), m.optString("url")).filter { it.isNotBlank() }.joinToString("\n\n").take(100_000)
                val i = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
                if (m.optString("title").isNotBlank()) i.putExtra(Intent.EXTRA_SUBJECT, m.optString("title").take(300))
                try { startActivity(Intent.createChooser(i, getString(R.string.share_title))) } catch (_: ActivityNotFoundException) { toast(R.string.no_app) }
                send(Protocol.reply(id, "share") { it.put("ok", true) })
            }
            "tts" -> speech().handle(m) { intent -> try { startActivity(intent) } catch (_: ActivityNotFoundException) { toast(R.string.no_app) } }
            "stt" -> {
                // Android's own speech screen: the microphone is used only while it is open (no app permission needed)
                val i = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                    .putExtra(RecognizerIntent.EXTRA_LANGUAGE, m.optString("lang", "km-KH").take(16))
                    .putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                try { sttId = id; listen.launch(i) } catch (_: ActivityNotFoundException) { sttId = null; send(Protocol.reply(id, "stt") { it.put("error", "unavailable") }) }
            }
            "saveFile" -> {
                val b64 = m.optString("b64")
                val name = Protocol.safeName(m.optString("name"))
                val mime = m.optString("mime").takeIf { Regex("^[a-z]+/[A-Za-z0-9.+_-]{1,100}$").matches(it) } ?: "application/octet-stream"
                io.execute {
                    val bytes = try { Base64.decode(b64, Base64.DEFAULT) } catch (_: Exception) { null }
                    runOnUiThread {
                        if (bytes == null) { toast(R.string.save_failed); return@runOnUiThread }
                        saveBytes = bytes
                        val i = Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(mime).putExtra(Intent.EXTRA_TITLE, name)
                        try { saveAs.launch(i) } catch (_: ActivityNotFoundException) { saveBytes = null; toast(R.string.no_app) }
                    }
                }
            }
            "toast" -> if (m.optString("key") == "tooLarge") toast(R.string.too_large)
            "back" -> {}
        }
    }

    private fun speech(): Speech = speech ?: Speech(this) { send(it) }.also { speech = it }

    protected fun has(p: String) = ContextCompat.checkSelfPermission(this, p) == PackageManager.PERMISSION_GRANTED
    protected fun toast(res: Int) = Toast.makeText(this, res, Toast.LENGTH_SHORT).show()
    private fun openOutside(uri: Uri) {
        try { startActivity(Intent(Intent.ACTION_VIEW, uri).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) } catch (_: ActivityNotFoundException) { toast(R.string.no_app) }
    }

    /** First visit without internet: a plain message with a retry button (later visits open from the app's cache). */
    private fun showOffline() {
        val html = """<!doctype html><meta name=viewport content="width=device-width,initial-scale=1"><body style="font-family:sans-serif;display:grid;place-items:center;min-height:90vh;margin:0;background:#eef1f5;color:#1a2333;text-align:center;padding:24px">
            <div><h2>${esc(getString(R.string.offline_title))}</h2><p>${esc(getString(R.string.offline_body))}</p>
            <p><a href="${esc(startUrl())}" style="display:inline-block;padding:12px 22px;border-radius:12px;background:#2d5196;color:#fff;text-decoration:none">${esc(getString(R.string.retry))}</a></p></div>"""
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }
    private fun esc(s: String) = s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;")

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.decorView.importantForAutofill = View.IMPORTANT_FOR_AUTOFILL_AUTO
    }

    override fun onPause() { super.onPause(); CookieManager.getInstance().flush() }

    override fun onDestroy() {
        speech?.shutdown(); speech = null
        fileCallback?.onReceiveValue(null); fileCallback = null
        pendingPermission?.deny(); pendingPermission = null
        proxy = null
        if (::web.isInitialized) { (web.parent as? ViewGroup)?.removeView(web); web.destroy() }
        io.shutdown()
        super.onDestroy()
    }
}
