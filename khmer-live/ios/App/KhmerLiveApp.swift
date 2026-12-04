// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/KhmerLiveApp.swift — target: KhmerLive.
//
// The shell: a splash, then the Khmer Live web app (the same PWA as in a browser) in a WKWebView,
// with native helpers the web app reaches through window.KhmerLiveNative (Web/BridgeShim.swift).
// Native screens are only: splash, the error/offline page and the address setting.

import SwiftUI

@main
struct KhmerLiveApp: App {
    @StateObject private var shell = ShellModel()
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(shell)
                .onOpenURL { shell.handle(url: $0) }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { shell.didBecomeActive() }
        }
    }
}

/// What the window shows and the objects that live as long as the app.
@MainActor
final class ShellModel: ObservableObject {
    enum Phase: Equatable { case splash, web, offline(String), settings }

    @Published var phase: Phase = .splash
    @Published private(set) var baseURL: URL
    /// Bumped to make the web view reload (after a settings change or "try again").
    @Published var reloadToken = 0

    let bridge: NativeBridge

    init() {
        let url = AppSettings.baseURL
        baseURL = url
        bridge = NativeBridge(base: url)
    }

    func webDidLoad() { if phase != .settings { phase = .web } }

    func webFailed(_ reason: String) { phase = .offline(reason) }

    func retry() { phase = .splash; reloadToken += 1 }

    func openSettings() { phase = .settings }

    func saveBaseURL(_ url: URL) {
        AppSettings.baseURL = url
        baseURL = url
        bridge.updateBase(url)
        retry()
    }

    func closeSettings() { phase = .splash; reloadToken += 1 }

    func didBecomeActive() { bridge.appBecameActive() }

    /// khmerlive://open — used by nothing yet except as a stable way to bring the app forward.
    func handle(url: URL) { bridge.appBecameActive() }
}
