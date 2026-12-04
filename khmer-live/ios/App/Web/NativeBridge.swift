// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Web/NativeBridge.swift — target: KhmerLive.
//
// Native side of window.KhmerLiveNative: receives the shim's messages, checks where they come from,
// dispatches them to the native modules, and pushes state/events back into the page.

import UIKit
import WebKit

@MainActor
final class NativeBridge: NSObject, WKScriptMessageHandler {
    private(set) var base: URL
    weak var webView: WKWebView?

    let media = MediaController()
    let auth = Biometrics()
    let files = FileActions()
    let printer = Printer()
    let meeting = MeetingKeepAlive()
    private let inbox: ShareInbox?
    /// Shares already pushed into the current page (reset when the page reloads and says hello).
    private var pushedShares: Set<String> = []
    private var darwinObserver: DarwinObserver?

    init(base: URL) {
        self.base = base
        inbox = ShareInbox.appGroup(AppSettings.appGroup)
        super.init()
        media.onStatus = { [weak self] status in self?.emit("media", BridgeJSON.encode(status)) }
        darwinObserver = DarwinObserver(name: ShareNotice.name) { [weak self] in
            Task { @MainActor in self?.pushShares() }
        }
    }

    func updateBase(_ url: URL) {
        base = url
        media.clearSession()               // a token for the old site must not be used for the new one
    }

    // MARK: install into a web view configuration

    func install(into controller: WKUserContentController) {
        controller.removeAllUserScripts()
        controller.removeScriptMessageHandler(forName: BridgeShim.handlerName, contentWorld: .page)
        guard let origin = BridgeOrigin.origin(of: base) else { return }
        let script = WKUserScript(source: BridgeShim.source(origin: origin, initial: initialCache()),
                                  injectionTime: .atDocumentStart, forMainFrameOnly: true, in: .page)
        controller.addUserScript(script)
        controller.add(WeakHandler(self), contentWorld: .page, name: BridgeShim.handlerName)
    }

    private func initialCache() -> [String: String] {
        let info = NativeInfo(versionName: AppSettings.versionName, versionCode: AppSettings.versionCode,
                              sdk: ProcessInfo.processInfo.operatingSystemVersion.majorVersion)
        return ["info": BridgeJSON.encode(info),
                "mediaStatus": BridgeJSON.encode(media.status),
                "canAuthenticate": auth.canAuthenticate(),
                "updateStatus": BridgeJSON.encode(UpdateInfo(current: AppSettings.versionCode))]
    }

    // MARK: WKScriptMessageHandler

    nonisolated func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
        // WebKit delivers script messages on the main thread.
        MainActor.assumeIsolated { self.receive(message) }
    }

    private func receive(_ message: WKScriptMessage) {
        let o = message.frameInfo.securityOrigin
        guard message.frameInfo.isMainFrame,
              BridgeOrigin.allows(protocol: o.protocol, host: o.host, port: o.port, base: base) else { return }
        guard let call = try? BridgeCall.decode(message.body) else { return }
        handle(call)
    }

    private func handle(_ call: BridgeCall) {
        switch call {
        case .hello:
            pushedShares.removeAll()
            set("canAuthenticate", auth.canAuthenticate())
            set("mediaStatus", BridgeJSON.encode(media.status))
            pushShares()
        case let .setSession(token, serverUrl, _):
            // The device token may only go back to the configured site (same origin).
            guard let server = BaseURL.sameSite(serverUrl, base: base), !token.isEmpty else { return }
            media.setSession(token: token, server: server)
        case .clearSession:
            media.clearSession()
        case let .startMedia(options):
            media.start(optionsJson: options)
        case .stopMedia: media.stop()
        case .pauseMedia: media.pause()
        case .resumeMedia: media.resume()
        case .skipMedia: media.skip()
        case .replayMedia: media.replay()
        case let .releaseShare(id):
            inbox?.release(id: id)
            pushedShares.remove(id)
        case let .authenticate(id, title):
            auth.authenticate(reason: title) { [weak self] ok, error in
                self?.emit("auth", BridgeJSON.encode(AuthResult(id: id, ok: ok, error: error)))
            }
        case .checkUpdate, .startUpdate:
            // A sideloaded iOS app cannot update itself; a new build is installed from the computer.
            emit("update", BridgeJSON.encode(UpdateInfo(current: AppSettings.versionCode)))
        case let .startMeetingService(title):
            meeting.start(title: title)
        case .stopMeetingService:
            meeting.stop()
        case let .keepScreenOn(on):
            UIApplication.shared.isIdleTimerDisabled = on || meeting.isRunning
        case let .saveFile(name, mime, b64):
            files.save(name: name, mime: mime, base64: b64, from: presenter())
        case let .shareFile(name, mime, b64, text):
            files.share(name: name, mime: mime, base64: b64, text: text, from: presenter())
        case let .printHtml(html, job):
            printer.print(html: html, jobName: job)
        }
    }

    // MARK: back into the page

    func emit(_ event: String, _ json: String) {
        run("window.__klShim&&window.__klShim.emit(\(JS.literal(event)),\(JS.literal(json)))")
    }

    private func set(_ key: String, _ json: String) {
        run("window.__klShim&&window.__klShim.set(\(JS.literal(key)),\(JS.literal(json)))")
    }

    private func run(_ js: String) {
        guard let wv = webView, BridgeOrigin.allows(wv.url, base: base) else { return }
        wv.evaluateJavaScript(js, in: nil, in: .page) { _ in }
    }

    /// Pushes every complete shared item the page has not received yet, in 768 kB base64 chunks.
    func pushShares() {
        guard let inbox, webView != nil else { return }
        for item in inbox.list() where !pushedShares.contains(item.id) {
            pushedShares.insert(item.id)
            run("window.__klShim&&window.__klShim.shareBegin(\(JS.literal(BridgeJSON.encode(item))))")
            for r in ShareChunks.ranges(total: item.size) {
                let b64 = inbox.read(id: item.id, offset: r.offset, length: r.length).base64EncodedString()
                run("window.__klShim&&window.__klShim.shareChunk(\(JS.literal(item.id)),\(JS.literal(b64)))")
            }
            run("window.__klShim&&window.__klShim.shareEnd(\(JS.literal(item.id)))")
        }
    }

    // MARK: lifecycle

    func appBecameActive() {
        set("canAuthenticate", auth.canAuthenticate())
        pushShares()
        emit("resume", "{}")
        meeting.returnedToForeground()
    }

    private func presenter() -> UIViewController? {
        var vc = webView?.window?.rootViewController
        while let p = vc?.presentedViewController { vc = p }
        return vc
    }
}

/// WKUserContentController keeps a strong reference to its handlers; this breaks the cycle.
final class WeakHandler: NSObject, WKScriptMessageHandler {
    weak var target: WKScriptMessageHandler?
    init(_ t: WKScriptMessageHandler) { target = t }
    func userContentController(_ c: WKUserContentController, didReceive m: WKScriptMessage) {
        target?.userContentController(c, didReceive: m)
    }
}
