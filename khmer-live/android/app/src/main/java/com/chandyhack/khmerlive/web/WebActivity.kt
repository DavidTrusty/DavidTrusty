package com.chandyhack.khmerlive.web

import android.Manifest
import android.annotation.SuppressLint
import android.app.Activity
import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.MediaStore
import android.animation.ValueAnimator
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.window.OnBackInvokedCallback
import android.window.OnBackInvokedDispatcher
import android.widget.Button
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.core.content.FileProvider
import com.chandyhack.khmerlive.AdvancedActivity
import com.chandyhack.khmerlive.AppState
import com.chandyhack.khmerlive.BuildConfig
import com.chandyhack.khmerlive.EdgeToEdge
import com.chandyhack.khmerlive.MediaActivity
import com.chandyhack.khmerlive.PermissionStatus
import com.chandyhack.khmerlive.Prefs
import com.chandyhack.khmerlive.R
import com.chandyhack.khmerlive.TokenStore
import com.chandyhack.khmerlive.TranslateService
import com.chandyhack.khmerlive.meeting.MeetingService
import com.chandyhack.khmerlive.update.UpdateMachine
import com.chandyhack.khmerlive.update.Updater
import org.json.JSONObject
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.FutureTask
import java.util.concurrent.TimeUnit

/**
 * The main screen: hosts the Khmer Live web app (conversation, meetings, documents, camera / text /
 * audio translation, language assistant …) in a WebView and adds what a browser cannot do through
 * [NativeBridge]. The father opens the app and is in the web app — no browser needed.
 *
 *  - only the configured origin is loaded in the app; links elsewhere open in the browser;
 *  - microphone / camera are granted to the app's own origin only, after Android's permission;
 *  - <input type=file> works (images incl. camera, audio, .docx, backups);
 *  - Back = history back, then leave; a Khmer offline page with "try again"; edge-to-edge;
 *  - files shared from other apps are kept for the web app (event 'shared');
 *  - while a meeting service runs, nothing pauses the WebView.
 */
class WebActivity : Activity(), NativeBridge.Host {
    override lateinit var prefs: Prefs
    private lateinit var tokenStore: TokenStore
    override lateinit var shares: ShareStore
    private lateinit var intake: ShareIntake
    private lateinit var updater: Updater
    private var web: WebView? = null
    private lateinit var bridge: NativeBridge
    private val main = Handler(Looper.getMainLooper())
    private val io = Executors.newSingleThreadExecutor { r -> Thread(r, "kl-share").apply { isDaemon = true } }
    /** origin of the address loaded into the WebView (to notice a change in the advanced screen) */
    private var loadedBase: String? = null
    private var firstPageShown = false
    private var lastMediaJson = ""
    private var backCallback: Any? = null

    // pending web permission / file chooser
    private var pendingPermission: PermissionRequest? = null
    /** one Android permission dialog at a time (3.3.2); a second request made meanwhile used to be refused without any dialog */
    private val permQueue = PermissionGate.Queue { perms -> permAskedAt = android.os.SystemClock.elapsedRealtime(); requestPermissions(perms.toTypedArray(), REQ_PERMISSIONS) }
    private var permAskedAt = 0L
    /** the answer last given to the page's own microphone/camera request, for the diagnostics */
    @Volatile private var lastWebRequest = ""
    private var lastPermissionsJson = ""
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var fileParams: WebChromeClient.FileChooserParams? = null
    private var cameraFile: File? = null
    /** 3.8: on-device text recognition for camera translation (created on first use) */
    private val ocrEngine by lazy { com.chandyhack.khmerlive.OcrEngine() }
    /** 3.8: the user tapped "Translate copied text"; the clipboard is read once the window has the focus */
    private var clipboardPending = false

    private val mediaObserver: (AppState.Snapshot) -> Unit = { emitMedia() }
    private val meetingListener: (Boolean) -> Unit = { running -> main.post { onMeetingChanged(running) } }
    private val updateListener: (UpdateMachine.Snapshot) -> Unit = { main.post { emit("update", updater.machine.json()); renderCard() } }

    override fun attachBaseContext(base: Context) = super.attachBaseContext(Prefs.localized(base))

    // ---- NativeBridge.Host ------------------------------------------------------------------------

    override val versionName: String get() = BuildConfig.VERSION_NAME
    override val versionCode: Int get() = BuildConfig.VERSION_CODE
    override val sdk: Int get() = Build.VERSION.SDK_INT
    override fun power(): BridgeJson.Power = PermissionStatus.power(this)
    override fun baseUrl(): String = prefs.webUrl
    override fun saveToken(token: String) = tokenStore.set(token)
    override fun clearToken() = tokenStore.clear()

    /** The URL of the page in the WebView, read on the UI thread at the moment of the call. */
    override fun pageUrl(): String? {
        if (Looper.myLooper() == Looper.getMainLooper()) return web?.url
        val task = FutureTask { web?.url }
        main.post(task)
        return try { task.get(2, TimeUnit.SECONDS) } catch (_: Exception) { null } // no answer → no access
    }

    override fun send(action: String) { main.post { TranslateService.send(this, action) } }

    override fun startMedia() = main.post {
        startActivity(Intent(this, MediaActivity::class.java).putExtra(MediaActivity.EXTRA_AUTOSTART, !AppState.snapshot.running).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP))
    }.let { }

    override fun openMediaSettings() = main.post {
        startActivity(Intent(this, MediaActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP))
    }.let { }

    override fun authenticate(id: String, title: String) = main.post {
        Biometrics.authenticate(this, title.ifBlank { getString(R.string.auth_title) }) { ok, err -> emit("auth", BridgeJson.auth(id, ok, err)) }
    }.let { }

    override fun canAuthenticate(): String = Biometrics.can(this)
    override fun checkUpdate() { updater.webHasUi = true; updater.check(force = true) }
    override fun startUpdate() { updater.webHasUi = true; main.post { updater.start() } }
    override fun updateJson(): String { updater.webHasUi = true; return updater.machine.json() }

    override fun startMeeting(title: String) = main.post {
        // optional: the meeting works without the notification permission. Asked once, after any dialog already open.
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED && !prefs.notificationsAsked) {
            prefs.notificationsAsked = true
            askAndroid(listOf(Manifest.permission.POST_NOTIFICATIONS)) { }
        }
        try { MeetingService.start(this, title) } catch (e: Exception) { emit("meeting", JSONObject().put("running", false).put("reason", "start_failed").toString()) }
    }.let { }

    override fun stopMeeting() = main.post { MeetingService.stop(this) }.let { }

    override fun keepScreenOn(on: Boolean) = main.post {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }.let { }

    override fun saveFile(name: String, mime: String, b64: String): Boolean {
        val ok = FileOps.save(this, name, mime, b64)
        main.post { Toast.makeText(this, if (ok) R.string.file_saved else R.string.file_save_failed, Toast.LENGTH_LONG).show() }
        return ok
    }

    override fun shareFile(name: String, mime: String, b64: String, text: String): Boolean {
        val f = FileOps.prepareShare(this, name, mime, b64) ?: return false
        main.post { try { startActivity(FileOps.shareIntent(this, f, mime, text)) } catch (_: Exception) { Toast.makeText(this, R.string.share_failed, Toast.LENGTH_LONG).show() } }
        return true
    }

    /** the offscreen print view, kept until the next print or the end of the activity */
    private var printView: WebView? = null
    override fun printHtml(html: String, job: String) = main.post { printView?.destroy(); printView = FileOps.print(this, html, job, prefs.webUrl) }.let { }

    // ---- permissions for the page and the diagnostics (bridge 2) ---------------------------------------

    override fun deviceJson(originOk: Boolean): String = BridgeJson.device(PermissionStatus.device(this, versionName, versionCode, originOk))

    override fun permissionsJson(): String =
        BridgeJson.permissions(PermissionStatus.snapshot(this, prefs, lastWebRequest, Build.VERSION.SDK_INT >= 24 && isInMultiWindowMode))

    override fun requestPermission(name: String) = main.post {
        val p = when (name) {
            "microphone" -> Manifest.permission.RECORD_AUDIO
            "camera" -> Manifest.permission.CAMERA
            else -> if (Build.VERSION.SDK_INT >= 33) Manifest.permission.POST_NOTIFICATIONS else null
        }
        if (p == null || PermissionStatus.granted(this, p)) { emitPermissions(force = true); return@post }
        askAndroid(listOf(p)) { blocked -> if (p in blocked) PermissionStatus.blockedDialog(this, p) }
    }.let { }

    override fun openSettings(page: String) = main.post { PermissionStatus.openSettings(this, page) }.let { }
    override fun ocr(id: String, dataUrl: String, script: String) { ocrEngine.read(id, dataUrl, script) { json -> main.post { emit("ocr", json) } } }

    // 4.2 bridge 9: Compare voices plays through the app's own player; the answer is event "voicePreview"
    private val previewer by lazy {
        com.chandyhack.khmerlive.VoicePreviewer(this, prefs,
            com.chandyhack.khmerlive.core.ApiClient({ prefs.baseUrl }, { tokenStore.get() }, { prefs.spend }, register = { prefs.register }, glossary = { prefs.glossary }),
            { tokenStore.get() != null }) { json -> main.post { emit("voicePreview", json) } }
    }
    override fun previewVoice(r: BridgeJson.PreviewRequest) = previewer.play(r)
    override fun stopVoicePreview() = previewer.stop()

    /** Shows Android's dialog (queued), records the outcome, tells the page, then calls [then] with the permissions only Settings can still allow. */
    private fun askAndroid(permissions: List<String>, then: (blocked: List<String>) -> Unit) {
        permQueue.ask(permissions) {
            val blocked = PermissionStatus.noteResult(this, prefs, permissions, android.os.SystemClock.elapsedRealtime() - permAskedAt)
            emitPermissions(force = true)
            then(blocked)
        }
    }

    /** Tells the page the real Android state: after every dialog, on every return to the app, and when the window gets the focus back. */
    private fun emitPermissions(force: Boolean = false) {
        val json = try { permissionsJson() } catch (_: Exception) { return }
        if (!force && json == lastPermissionsJson) return
        lastPermissionsJson = json
        emit("permissions", json)
    }

    override fun emitMedia() {
        val json = bridge.mediaJson()
        main.post { if (json != lastMediaJson) { lastMediaJson = json; emit("media", json) } }
    }

    /** Delivers an event to the page — only to a page of the configured origin. */
    fun emit(event: String, json: String) {
        val script = NativeBridge.eventScript(event, json) ?: return
        val run = Runnable {
            val w = web ?: return@Runnable
            if (OriginGuard.sameOrigin(w.url, prefs.webUrl)) w.evaluateJavascript(script, null)
        }
        if (Looper.myLooper() == Looper.getMainLooper()) run.run() else main.post(run)
    }

    // ---- life cycle -------------------------------------------------------------------------------

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        prefs = Prefs(this); tokenStore = TokenStore(this)
        shares = ShareStore(File(cacheDir, "shares"))
        intake = ShareIntake(this, shares)
        updater = Updater.get(this)
        bridge = NativeBridge(this)
        setContentView(R.layout.activity_web)
        EdgeToEdge.apply(this, findViewById(R.id.root))

        findViewById<View>(R.id.splashLogo).setOnLongClickListener { openAdvanced(); true }
        findViewById<View>(R.id.offlineLogo).setOnLongClickListener { openAdvanced(); true }
        findViewById<View>(R.id.offlineAdvanced).setOnClickListener { openAdvanced() }
        findViewById<View>(R.id.offlineMedia).setOnClickListener { startActivity(Intent(this, MediaActivity::class.java)) }
        findViewById<View>(R.id.retryButton).setOnClickListener { retry() }
        main.postDelayed({ hideSplash() }, SPLASH_MAX_MS) // never stuck on the splash

        if (!createWebView()) return
        if (savedInstanceState != null) web?.restoreState(savedInstanceState)
        if (web?.url == null) load()
        handleIntent(intent)
        setupBack()
        updater.machine.listen(updateListener)
        updater.checkIfDue()
    }

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    private fun createWebView(): Boolean {
        val w = try { WebView(this) } catch (e: Exception) {
            // the system WebView is missing or being updated
            showOffline(getString(R.string.webview_missing)); return false
        }
        w.layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
        w.setBackgroundColor(getColor(R.color.bg))
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true          // localStorage (IndexedDB and service workers are always on in WebView)
            mediaPlaybackRequiresUserGesture = false // the Khmer voice may start after a translation arrives
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false) // target=_blank loads through shouldOverrideUrlLoading (origin rules apply)
            setGeolocationEnabled(false)
            safeBrowsingEnabled = true
            cacheMode = WebSettings.LOAD_DEFAULT
            userAgentString = "$userAgentString KhmerLiveAndroid/${BuildConfig.VERSION_NAME}"
            // textZoom is left at WebView's default, which follows the phone's font size
        }
        CookieManager.getInstance().setAcceptCookie(true)
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, false)
        w.addJavascriptInterface(bridge, NativeBridge.NAME) // every call checks the page origin (NativeBridge.allowed)
        w.webViewClient = client
        w.webChromeClient = chrome
        w.setDownloadListener { url, _, _, _, _ -> openExternal(url) }
        findViewById<ViewGroup>(R.id.webHolder).addView(w)
        web = w
        return true
    }

    private fun load() {
        val base = prefs.webUrl
        loadedBase = OriginGuard.origin(base)
        hideOffline()
        web?.loadUrl(base)
    }

    private fun retry() {
        if (web == null) { recreate(); return }
        hideOffline()
        if (web?.url.isNullOrEmpty() || web?.url == "about:blank") load() else web?.reload()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleIntent(intent)
    }

    private fun handleIntent(i: Intent?) {
        if (i == null) return
        when {
            intake.isShare(i) -> receiveShare(i)
            i.action == ACTION_STOP_MEETING -> {
                // the Stop button of the meeting notification: the web app ends the meeting (and saves); the service stops
                emit("meeting", JSONObject().put("running", false).put("reason", "notification_stop").toString())
                MeetingService.stop(this)
            }
            i.action == ACTION_SHOW_UPDATE -> { updater.webHasUi = false; renderCard() }
            // 3.8 Translate Anywhere: "Translate with Khmer Live" in another app's text-selection menu
            i.action == Intent.ACTION_PROCESS_TEXT -> receiveText(TextIntake.clean(i.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT)))
            // 3.8: the app shortcut "Translate copied text" (an explicit tap): read the clipboard once, with the focus
            i.action == TextIntake.ACTION_TRANSLATE_CLIPBOARD -> { clipboardPending = true; if (hasWindowFocus()) readClipboardOnce() }
        }
    }

    /** One clipboard read, only after the user's tap on the shortcut (Android allows it to the focused app only). */
    private fun readClipboardOnce() {
        if (!clipboardPending) return
        clipboardPending = false
        val cm = getSystemService(android.content.ClipboardManager::class.java)
        val text = try { cm?.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(this) } catch (_: Exception) { null }
        val clean = TextIntake.clean(text)
        if (clean == null) Toast.makeText(this, R.string.clipboard_empty, Toast.LENGTH_LONG).show() else receiveText(clean)
    }

    /** Text from a selection or the clipboard goes the same way as shared text: the Text translation screen. */
    private fun receiveText(text: String?) {
        if (text == null) { Toast.makeText(this, R.string.share_unsupported, Toast.LENGTH_LONG).show(); return }
        io.execute {
            val item = try { shares.add("text", "", "text/plain", text.toByteArray(Charsets.UTF_8).inputStream()) } catch (_: Exception) { null }
            main.post { if (item != null) emit("shared", item.toJson().toString()) }
        }
    }

    private fun receiveShare(i: Intent) {
        val copy = Intent(i) // read on a worker thread; the grant belongs to this activity
        io.execute {
            val r = intake.ingest(copy)
            main.post {
                r.items.forEach { emit("shared", it.toJson().toString()) }
                val msg = when {
                    ShareIntake.Problem.TOO_LARGE in r.problems -> R.string.share_too_large
                    ShareIntake.Problem.UNSUPPORTED in r.problems && r.items.isEmpty() -> R.string.share_unsupported
                    ShareIntake.Problem.UNREADABLE in r.problems && r.items.isEmpty() -> R.string.share_unreadable
                    r.items.isNotEmpty() -> R.string.share_received
                    else -> 0
                }
                if (msg != 0) Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
            }
        }
    }

    override fun onStart() {
        super.onStart()
        web?.onResume()
        AppState.observe(mediaObserver)
        MeetingService.listen(meetingListener)
        onMeetingChanged(MeetingService.running)
    }

    override fun onResume() {
        super.onResume()
        // the web address was changed in the advanced screen: load the new one (the old origin lost the bridge at once)
        if (web != null && loadedBase != null && loadedBase != OriginGuard.origin(prefs.webUrl)) load()
        updater.onAppResumed()
        emit("resume", "{}")
        emitPermissions(force = true) // back from Settings: the page learns at once what is allowed now
        renderCard()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        // Foldables and split screen: Settings can sit NEXT to the app, so onResume never runs when a
        // permission is changed there. Getting the focus back is the signal that still arrives.
        if (hasFocus) { emitPermissions(); readClipboardOnce() }
    }

    override fun onStop() {
        AppState.unobserve(mediaObserver)
        MeetingService.unlisten(meetingListener)
        // WebView.onPause only stops animations / geolocation, never JavaScript. During a meeting not even
        // that is done, and pauseTimers() is never called (it would stop every WebView's JavaScript timers).
        if (!MeetingService.running) web?.onPause()
        super.onStop()
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web?.saveState(outState)
    }

    override fun onDestroy() {
        updater.machine.unlisten(updateListener)
        unregisterBack()
        web?.let { w -> (w.parent as? ViewGroup)?.removeView(w); w.removeJavascriptInterface(NativeBridge.NAME); w.destroy() }
        web = null
        printView?.destroy(); printView = null
        io.shutdownNow()
        runCatching { ocrEngine.close() }
        super.onDestroy()
    }

    override fun onConfigurationChanged(newConfig: Configuration) {
        // rotation, folding, window size, dark mode: handled here (manifest configChanges) so the WebView — and a running meeting — is never recreated
        super.onConfigurationChanged(newConfig)
        EdgeToEdge.bars(this)
        findViewById<View>(R.id.root).requestApplyInsets()
    }

    /** While a meeting records, the WebView's renderer keeps "important" priority even when the app is not visible. */
    private fun onMeetingChanged(running: Boolean) {
        val w = web ?: return
        if (running) w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        else w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, true) // WebView's default
        emit("meeting", JSONObject().put("running", running).put("reason", "").toString())
    }

    private fun openAdvanced() = startActivity(Intent(this, AdvancedActivity::class.java))

    // ---- back -------------------------------------------------------------------------------------

    /** Android 10–12 only: from Android 13 the OnBackInvokedCallback below handles Back (and gestures). */
    @SuppressLint("GestureBackNavigation")
    @Suppress("DEPRECATION")
    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (web?.canGoBack() == true) web?.goBack() else super.onBackPressed()
    }

    /** Android 13+: a back callback only while the WebView has history, so the system "go home" gesture animation works otherwise. */
    private fun setupBack() { updateBack() }

    private fun updateBack() {
        if (Build.VERSION.SDK_INT < 33) return
        val want = web?.canGoBack() == true
        if (want && backCallback == null) {
            val cb = OnBackInvokedCallback { if (web?.canGoBack() == true) web?.goBack() else finish() }
            onBackInvokedDispatcher.registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, cb)
            backCallback = cb
        } else if (!want) unregisterBack()
    }

    private fun unregisterBack() {
        if (Build.VERSION.SDK_INT < 33) return
        (backCallback as? OnBackInvokedCallback)?.let { onBackInvokedDispatcher.unregisterOnBackInvokedCallback(it) }
        backCallback = null
    }

    // ---- WebView clients --------------------------------------------------------------------------

    private val client = object : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val url = request.url.toString()
            if (OriginGuard.stayInApp(url, prefs.webUrl)) return false
            // 3.5.2: the app's own address was redirected to another site before anyone tapped anything. Opening that in
            // the browser would silently show the website version (no internal-audio capture): explain instead.
            if (request.isForMainFrame && request.isRedirect && !request.hasGesture()) {
                showOffline(getString(R.string.web_redirected, request.url.host ?: ""))
                return true
            }
            openExternal(url) // other origins never get the bridge: they leave the app
            return true
        }

        override fun onPageStarted(view: WebView, url: String?, favicon: Bitmap?) { lastMediaJson = "" }

        override fun onPageCommitVisible(view: WebView, url: String?) { hideSplash() }

        override fun onPageFinished(view: WebView, url: String?) {
            hideSplash()
            updateBack()
            emitMedia()
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) { updateBack() }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError?) {
            if (request.isForMainFrame) showOffline(getString(R.string.offline_text))
        }

        override fun onReceivedSslError(view: WebView, handler: SslErrorHandler, error: SslError?) {
            handler.cancel() // never proceed on a certificate error
            showOffline(getString(R.string.offline_ssl))
        }

        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            // the page's process died (memory, crash): drop this WebView, show the retry page; the app itself keeps running
            (view.parent as? ViewGroup)?.removeView(view)
            view.destroy()
            if (web === view) web = null
            showOffline(getString(R.string.offline_crashed))
            return true
        }
    }

    private val chrome = object : WebChromeClient() {
        override fun onPermissionRequest(request: PermissionRequest) {
            main.post { handlePermission(request) }
        }

        override fun onPermissionRequestCanceled(request: PermissionRequest) {
            if (pendingPermission === request) pendingPermission = null
        }

        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback; fileParams = params
            val wantsImage = params.acceptTypes.any { it.isBlank() || it.startsWith("image") || it == "*/*" }
            // optional: without the camera permission the chooser simply offers files and photos only
            if (wantsImage && hasCameraApp() && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED && !prefs.permBlocked(Manifest.permission.CAMERA)) {
                askAndroid(listOf(Manifest.permission.CAMERA)) { openChooser() }
            } else openChooser()
            return true
        }
    }

    // ---- microphone / camera for the page -----------------------------------------------------------

    private fun handlePermission(request: PermissionRequest) {
        // only the app's own origin may use the microphone or camera; the REAL Android state is read every time
        val originOk = OriginGuard.sameOrigin(request.origin.toString(), prefs.webUrl)
        when (val d = PermissionGate.decide(originOk, request.resources.toList()) { PermissionStatus.granted(this, it) }) {
            is PermissionGate.Decision.Deny -> {
                lastWebRequest = if (d.reason == "origin") "refused_origin" else "refused_unsupported"
                android.util.Log.w("KhmerLivePerm", "page request refused: ${d.reason}")
                request.deny()
            }
            is PermissionGate.Decision.Grant -> { lastWebRequest = "granted"; request.grant(d.resources.toTypedArray()) }
            is PermissionGate.Decision.Ask -> {
                pendingPermission?.deny()
                pendingPermission = request
                lastWebRequest = "asking"
                askAndroid(d.permissions) { blocked ->
                    if (pendingPermission !== request) return@askAndroid // cancelled by the page meanwhile
                    pendingPermission = null
                    val granted = PermissionGate.afterResult(d.resources) { PermissionStatus.granted(this, it) }
                    if (granted.isNotEmpty()) { lastWebRequest = "granted"; request.grant(granted.toTypedArray()); return@askAndroid }
                    lastWebRequest = "refused_android"
                    request.deny()
                    val first = d.permissions.first()
                    // Android no longer asks → name the permission and offer its settings page; otherwise just say what happened
                    if (first in blocked) PermissionStatus.blockedDialog(this, first)
                    else Toast.makeText(this, getString(R.string.perm_denied_named, PermissionStatus.label(this, first)), Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        // results may be empty (interrupted request): the queue's job reads the real state itself
        if (requestCode == REQ_PERMISSIONS) permQueue.finished()
    }

    // ---- file chooser -------------------------------------------------------------------------------

    private fun hasCameraApp(): Boolean = packageManager.hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)

    private fun openChooser() {
        val params = fileParams ?: return
        val content = Intent(Intent.ACTION_GET_CONTENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            val types = params.acceptTypes.map { it.trim() }.filter { it.contains('/') }
            // ".docx" style accept values carry no type: then everything is offered and the web app checks
            type = if (types.size == 1) types[0] else "*/*"
            if (types.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, types.toTypedArray())
            if (params.mode == WebChromeClient.FileChooserParams.MODE_OPEN_MULTIPLE) putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
        }
        val extra = ArrayList<Intent>()
        val wantsImage = params.acceptTypes.any { it.isBlank() || it.startsWith("image") || it == "*/*" }
        cameraFile = null
        if (wantsImage && hasCameraApp() && checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
            try {
                val dir = File(cacheDir, "camera").apply { mkdirs(); listFiles()?.forEach { it.delete() } }
                val f = File(dir, "camera-${System.currentTimeMillis()}.jpg")
                val uri = FileProvider.getUriForFile(this, FileOps.authority(this), f)
                extra.add(Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION or Intent.FLAG_GRANT_READ_URI_PERMISSION))
                cameraFile = f
            } catch (_: Exception) { }
        }
        val chooser = Intent.createChooser(content, getString(R.string.choose_file)).apply {
            if (extra.isNotEmpty()) putExtra(Intent.EXTRA_INITIAL_INTENTS, extra.toTypedArray())
        }
        try {
            @Suppress("DEPRECATION") startActivityForResult(chooser, REQ_FILE)
        } catch (_: ActivityNotFoundException) {
            fileCallback?.onReceiveValue(null); fileCallback = null
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        @Suppress("DEPRECATION") super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != REQ_FILE) return
        val cb = fileCallback ?: return
        fileCallback = null
        var result: Array<Uri>? = null
        if (resultCode == RESULT_OK) {
            val uris = ArrayList<Uri>()
            data?.clipData?.let { c -> for (i in 0 until c.itemCount) c.getItemAt(i).uri?.let { uris.add(it) } }
            data?.data?.let { if (it !in uris) uris.add(it) }
            val cam = cameraFile
            if (uris.isEmpty() && cam != null && cam.length() > 0) uris.add(FileProvider.getUriForFile(this, FileOps.authority(this), cam))
            if (uris.isNotEmpty()) result = uris.toTypedArray()
        }
        cb.onReceiveValue(result)
    }

    // ---- native layers ------------------------------------------------------------------------------

    private fun openExternal(url: String) {
        if (!OriginGuard.externalAllowed(url)) return
        try { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE)) }
        catch (_: ActivityNotFoundException) { Toast.makeText(this, R.string.no_app_for_link, Toast.LENGTH_LONG).show() }
    }

    private fun hideSplash() {
        if (firstPageShown) return
        firstPageShown = true
        val s = findViewById<View>(R.id.splash)
        if (!ValueAnimator.areAnimatorsEnabled()) { s.visibility = View.GONE; renderCard(); return }
        s.animate().alpha(0f).setDuration(220).withEndAction { s.visibility = View.GONE; renderCard() }.start()
    }

    private fun showOffline(text: String) {
        firstPageShown = true
        findViewById<View>(R.id.splash).visibility = View.GONE
        findViewById<TextView>(R.id.offlineText).text = text
        findViewById<View>(R.id.offline).visibility = View.VISIBLE
    }

    private fun hideOffline() { findViewById<View>(R.id.offline).visibility = View.GONE }

    /** The native card: an available update (unless the web app shows its own), else the one-time debug-build notice. */
    private fun renderCard() {
        val card = findViewById<View>(R.id.card)
        if (!firstPageShown) { card.visibility = View.GONE; return }
        val s = updater.machine.snapshot
        val title = findViewById<TextView>(R.id.cardTitle)
        val text = findViewById<TextView>(R.id.cardText)
        val progress = findViewById<ProgressBar>(R.id.cardProgress)
        val primary = findViewById<Button>(R.id.cardPrimary)
        val secondary = findViewById<Button>(R.id.cardSecondary)
        val km = prefs.uiLang != "en"
        val m = s.available
        if (m != null && !updater.webHasUi && !updateDismissed) {
            card.visibility = View.VISIBLE
            title.text = getString(R.string.update_available, m.versionName)
            val busy = s.state == UpdateMachine.State.DOWNLOADING || s.state == UpdateMachine.State.VERIFYING || s.state == UpdateMachine.State.INSTALLING
            text.text = when {
                s.state == UpdateMachine.State.ERROR -> Updater.errorText(this, s.error)
                s.state == UpdateMachine.State.DOWNLOADING -> getString(R.string.update_downloading, (s.progress * 100).toInt())
                s.state == UpdateMachine.State.VERIFYING -> getString(R.string.update_verifying)
                s.state == UpdateMachine.State.INSTALLING -> getString(R.string.update_installing)
                else -> (if (km) m.notesKm else m.notesEn).ifBlank { getString(R.string.update_default_notes) }
            }
            progress.visibility = if (s.state == UpdateMachine.State.DOWNLOADING) View.VISIBLE else View.GONE
            progress.progress = (s.progress * 1000).toInt()
            primary.isEnabled = !busy && s.error != "migration"
            primary.setText(if (s.state == UpdateMachine.State.ERROR && s.error != "allow_source") R.string.retry else R.string.update_install)
            primary.setOnClickListener { updater.start() }
            secondary.setText(R.string.later)
            secondary.setOnClickListener { updateDismissed = true; renderCard() }
            return
        }
        if (isDebugBuild() && System.currentTimeMillis() - prefs.debugNoticeDismissedAt > 7 * 24 * 3600_000L) {
            card.visibility = View.VISIBLE
            title.setText(R.string.debug_notice_title)
            text.setText(R.string.debug_notice)
            progress.visibility = View.GONE
            primary.isEnabled = true
            primary.setText(R.string.understood)
            primary.setOnClickListener { prefs.debugNoticeDismissedAt = System.currentTimeMillis(); renderCard() }
            secondary.setText(R.string.advanced)
            secondary.setOnClickListener { openAdvanced() }
            return
        }
        card.visibility = View.GONE
    }

    private var updateDismissed = false

    private fun isDebugBuild() = (applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE) != 0

    companion object {
        const val ACTION_STOP_MEETING = "com.chandyhack.khmerlive.STOP_MEETING"
        const val ACTION_SHOW_UPDATE = "com.chandyhack.khmerlive.SHOW_UPDATE"
        private const val REQ_PERMISSIONS = 20
        private const val REQ_FILE = 22
        private const val SPLASH_MAX_MS = 8000L
    }
}
