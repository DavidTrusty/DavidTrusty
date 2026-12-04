// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Views/SettingsView.swift — target: KhmerLive.
//
// The one native setting: the web app's address (default https://translate.chandyhack.com/).
// Only https is accepted. Changing it clears the media session token (it belonged to the old site).

import SwiftUI

struct SettingsView: View {
    @EnvironmentObject var shell: ShellModel
    @State private var text = ""
    @State private var invalid = false
    private let l = L10n.current

    var body: some View {
        VStack(spacing: 0) {
            // titanium hero band
            VStack(alignment: .leading, spacing: 6) {
                Text(l.settings).font(.largeTitle.weight(.bold)).foregroundStyle(Glass.heroText)
                Text(l.appName).font(.title3).foregroundStyle(Glass.heroTextDim)
            }
            .padding(.horizontal, 24).padding(.top, 24).padding(.bottom, 28)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Glass.titanium.ignoresSafeArea(edges: .top))

            ScrollView {
                VStack(spacing: 18) {
                    GlassCard {
                        Text(l.addressTitle).font(.title3.weight(.semibold)).foregroundStyle(Glass.text)
                        Text(l.addressHelp).font(.body).foregroundStyle(Glass.text2).fixedSize(horizontal: false, vertical: true)
                        TextField("https://", text: $text)
                            .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                            .font(.title3)
                            .padding(.horizontal, 14).frame(minHeight: Glass.minTouch)
                            .background(RoundedRectangle(cornerRadius: 14).fill(Glass.bg2))
                            .overlay(RoundedRectangle(cornerRadius: 14).stroke(invalid ? Glass.danger : Glass.border))
                            .accessibilityIdentifier("settings-address")
                        if invalid { Text(l.addressInvalid).foregroundStyle(Glass.danger) }
                        Button(l.resetDefault) { text = AppSettings.defaultBaseURL.absoluteString; invalid = false }
                            .buttonStyle(GlassButtonStyle(prominent: false))
                            .accessibilityIdentifier("settings-default")
                    }
                    Button(l.save) {
                        if let u = BaseURL.normalize(text) { shell.saveBaseURL(u) } else { invalid = true }
                    }
                    .buttonStyle(GlassButtonStyle())
                    .accessibilityIdentifier("settings-save")
                    Button(l.cancel) { shell.closeSettings() }
                        .buttonStyle(GlassButtonStyle(prominent: false))
                        .accessibilityIdentifier("settings-cancel")
                    Text("\(l.version) \(AppSettings.versionName) (\(AppSettings.versionCode)) · \(l.nativeNote)")
                        .font(.footnote).foregroundStyle(Glass.text2).multilineTextAlignment(.center)
                }
                .padding(24)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
        }
        .background(GlacierBackground())
        .onAppear { text = shell.baseURL.absoluteString }
    }
}
