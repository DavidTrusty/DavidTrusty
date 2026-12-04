// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Views/OfflineView.swift — target: KhmerLive.
//
// Shown when the web app cannot be loaded (no internet, server down, wrong address). Honest about
// offline use: the web app itself needs the server for recognition and translation; this shell
// keeps no offline copy of it (WKWebView may use its normal HTTP cache, nothing more).

import SwiftUI

struct OfflineView: View {
    @EnvironmentObject var shell: ShellModel
    let reason: String
    @State private var showDetails = false
    private let l = L10n.current

    var body: some View {
        VStack(spacing: 20) {
            Spacer()
            Image(systemName: "wifi.exclamationmark")
                .font(.system(size: 56, weight: .regular)).foregroundStyle(Glass.accentStrong)
                .accessibilityHidden(true)
            GlassCard {
                Text(l.offlineTitle).font(.title2.weight(.bold)).foregroundStyle(Glass.text)
                Text(l.offlineBody).font(.title3).foregroundStyle(Glass.text2).fixedSize(horizontal: false, vertical: true)
                if showDetails {
                    Text(reason).font(.footnote.monospaced()).foregroundStyle(Glass.text2)
                    Text(shell.baseURL.absoluteString).font(.footnote.monospaced()).foregroundStyle(Glass.text2)
                }
            }
            Button(l.retry) { shell.retry() }
                .buttonStyle(GlassButtonStyle())
                .accessibilityIdentifier("offline-retry")
            HStack(spacing: 12) {
                Button(l.details) { showDetails.toggle() }
                    .buttonStyle(GlassButtonStyle(prominent: false))
                    .accessibilityIdentifier("offline-details")
                Button(l.settings) { shell.openSettings() }
                    .buttonStyle(GlassButtonStyle(prominent: false))
                    .accessibilityIdentifier("offline-settings")
            }
            Spacer()
        }
        .padding(24)
        .frame(maxWidth: 560)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .background(GlacierBackground())
    }
}
