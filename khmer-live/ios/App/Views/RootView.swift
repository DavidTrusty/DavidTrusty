// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Views/RootView.swift — target: KhmerLive.
//
// The web view stays mounted underneath (it loads while the splash shows); the native screens are
// laid over it: splash → web app; on failure the offline page; from there (or a stalled splash)
// the address setting. Nothing native appears on the main path once the web app is up.

import SwiftUI

struct RootView: View {
    @EnvironmentObject var shell: ShellModel

    var body: some View {
        ZStack {
            GlacierBackground()
            WebContainer()
                .ignoresSafeArea(edges: .bottom)
                .opacity(shell.phase == .web ? 1 : 0)
                .accessibilityHidden(shell.phase != .web)
            switch shell.phase {
            case .splash: SplashView().transition(.opacity)
            case .offline(let reason): OfflineView(reason: reason).transition(.opacity)
            case .settings: SettingsView().transition(.opacity)
            case .web: EmptyView()
            }
        }
        .animation(.easeInOut(duration: 0.25), value: shell.phase)
        .preferredColorScheme(.light)
    }
}
