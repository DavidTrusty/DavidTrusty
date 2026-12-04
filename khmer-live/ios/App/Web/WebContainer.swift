// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Web/WebContainer.swift — target: KhmerLive.
//
// The WKWebView that shows the Khmer Live web app at the configured address.
//   • Only the configured origin is loaded inside the app; links to other sites open in Safari, so
//     the bridge is never visible to another site (and the shim checks the origin again).
//   • Microphone/camera requests (getUserMedia) from the configured origin are granted without a
//     second, WebKit-level prompt; iOS still shows its own one-time permission prompt with the text
//     from Info.plist. Requests from any other origin are refused.
//   • JavaScript alert/confirm are shown as native alerts (WKWebView shows nothing by default).
//   • A failed first load shows the native offline page (ShellModel.webFailed).

import SwiftUI
import WebKit

struct WebContainer: UIViewRepresentable {
    @EnvironmentObject var shell: ShellModel

    func makeCoordinator() -> Coordinator { Coordinator(shell: shell) }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        config.allowsInlineMediaPlayback = true
        config.mediaTypesRequiringUserActionForPlayback = []      // the Khmer voice may start by itself
        config.websiteDataStore = .default()                      // keep the web app's login and saved documents
        config.defaultWebpagePreferences.allowsContentJavaScript = true
        shell.bridge.install(into: config.userContentController)

        let wv = WKWebView(frame: .zero, configuration: config)
        wv.navigationDelegate = context.coordinator
        wv.uiDelegate = context.coordinator
        wv.allowsBackForwardNavigationGestures = false
        wv.isOpaque = false
        wv.backgroundColor = UIColor(red: 0xED / 255, green: 0xF1 / 255, blue: 0xF6 / 255, alpha: 1)
        wv.scrollView.contentInsetAdjustmentBehavior = .never
        #if DEBUG
        if #available(iOS 16.4, *) { wv.isInspectable = true }  // Safari Web Inspector from a Mac, debug builds only
        #endif
        shell.bridge.webView = wv
        context.coordinator.load(wv, base: shell.baseURL)
        return wv
    }

    func updateUIView(_ wv: WKWebView, context: Context) {
        let c = context.coordinator
        if c.loadedToken != shell.reloadToken || c.loadedBase != shell.baseURL {
            shell.bridge.install(into: wv.configuration.userContentController)
            c.load(wv, base: shell.baseURL)
            c.loadedToken = shell.reloadToken
        }
    }

    @MainActor
    final class Coordinator: NSObject, WKNavigationDelegate, WKUIDelegate {
        let shell: ShellModel
        var loadedToken = 0
        var loadedBase: URL?

        init(shell: ShellModel) { self.shell = shell }

        func load(_ wv: WKWebView, base: URL) {
            loadedBase = base
            wv.load(URLRequest(url: base, cachePolicy: .useProtocolCachePolicy, timeoutInterval: 30))
        }

        // MARK: navigation

        func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction,
                     decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            guard let url = action.request.url else { decisionHandler(.cancel); return }
            let scheme = url.scheme?.lowercased() ?? ""
            if scheme == "about" || scheme == "blob" || scheme == "data" { decisionHandler(.allow); return }
            if BridgeOrigin.allows(url, base: shell.baseURL) { decisionHandler(.allow); return }
            // Everything else (other websites, tel:, mailto:, App Store links) leaves the app.
            if action.targetFrame?.isMainFrame ?? true { UIApplication.shared.open(url) }
            decisionHandler(.cancel)
        }

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { shell.webDidLoad() }

        func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
            if (error as NSError).code == NSURLErrorCancelled { return }
            shell.webFailed((error as NSError).localizedDescription)
        }

        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            if (error as NSError).code == NSURLErrorCancelled { return }
            shell.webFailed((error as NSError).localizedDescription)
        }

        func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

        // MARK: UI

        /// window.open / target=_blank: same site → this view; anything else → Safari.
        func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration,
                     for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
            if let url = action.request.url {
                if BridgeOrigin.allows(url, base: shell.baseURL) { webView.load(action.request) }
                else { UIApplication.shared.open(url) }
            }
            return nil
        }

        func webView(_ webView: WKWebView, requestMediaCapturePermissionFor origin: WKSecurityOrigin,
                     initiatedByFrame frame: WKFrameInfo, type: WKMediaCaptureType,
                     decisionHandler: @escaping @MainActor @Sendable (WKPermissionDecision) -> Void) {
            let ok = frame.isMainFrame && BridgeOrigin.allows(protocol: origin.protocol, host: origin.host, port: origin.port, base: shell.baseURL)
            decisionHandler(ok ? .grant : .deny)
        }

        func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable () -> Void) {
            guard let vc = presenter(webView) else { completionHandler(); return }
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
            vc.present(a, animated: true)
        }

        func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String,
                     initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping @MainActor @Sendable (Bool) -> Void) {
            guard let vc = presenter(webView) else { completionHandler(false); return }
            let l = L10n.current
            let a = UIAlertController(title: nil, message: message, preferredStyle: .alert)
            a.addAction(UIAlertAction(title: l.cancel, style: .cancel) { _ in completionHandler(false) })
            a.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
            vc.present(a, animated: true)
        }

        private func presenter(_ wv: WKWebView) -> UIViewController? {
            var vc = wv.window?.rootViewController
            while let p = vc?.presentedViewController { vc = p }
            return vc
        }
    }
}
