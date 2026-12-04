// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Views/SplashView.swift — target: KhmerLive. Hybrid Glass: titanium hero band on glacier.
// If loading takes longer than 8 seconds, the Settings button appears (wrong address, captive Wi-Fi).

import SwiftUI

struct SplashView: View {
    @EnvironmentObject var shell: ShellModel
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var stalled = false
    @State private var pulse = false
    private let l = L10n.current

    var body: some View {
        VStack(spacing: 28) {
            Spacer()
            ZStack {
                Circle().fill(Glass.titanium).frame(width: 148, height: 148)
                Circle().stroke(Glass.steel.opacity(0.55), lineWidth: 2).frame(width: 148, height: 148)
                    .scaleEffect(pulse && !reduceMotion ? 1.18 : 1).opacity(pulse && !reduceMotion ? 0 : 1)
                Text("ខ្មែរ").font(.system(size: 40, weight: .semibold)).foregroundStyle(Glass.heroText)
            }
            .accessibilityHidden(true)
            Text(l.appName).font(.largeTitle.weight(.bold)).foregroundStyle(Glass.text)
            HStack(spacing: 10) {
                ProgressView().tint(Glass.accentStrong)
                Text(l.loading).font(.title3).foregroundStyle(Glass.text2)
            }
            Spacer()
            if stalled {
                Button(l.settings) { shell.openSettings() }
                    .buttonStyle(GlassButtonStyle(prominent: false))
                    .padding(.horizontal, 24)
                    .accessibilityIdentifier("splash-settings")
            }
        }
        .padding(.bottom, 24)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(GlacierBackground())
        .onAppear {
            if !reduceMotion { withAnimation(.easeOut(duration: 1.6).repeatForever(autoreverses: false)) { pulse = true } }
            DispatchQueue.main.asyncAfter(deadline: .now() + 8) { stalled = true }
        }
    }
}
