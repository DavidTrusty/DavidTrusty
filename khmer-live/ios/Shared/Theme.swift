// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Shared/Theme.swift — targets: KhmerLive app and KhmerLiveShare extension.
//
// HYBRID GLASS tokens, the same values as app/src/theme.ts (PALETTE), for the few native screens:
// glacier backgrounds, white glass cards with a fine border, titanium hero band, steel-blue fills
// with charcoal text on them. Steel-blue is a FILL colour; text on light backgrounds uses the
// deeper accentStrong (as theme.ts says). Semantic red/amber only for their meaning.

import SwiftUI

enum Glass {
    static let bg = Color(hex: 0xEDF1F6)
    static let bg2 = Color(hex: 0xF5F7FA)
    static let surface = Color(hex: 0xFFFFFF)
    static let border = Color(hex: 0xD5DDE7)
    static let text = Color(hex: 0x171D26)
    static let text2 = Color(hex: 0x728094)
    static let titanium = Color(hex: 0x1C2533)
    static let navTitanium = Color(hex: 0x1B2430)
    static let steel = Color(hex: 0x8EAAD3)
    static let ice = Color(hex: 0xE0EAF9)
    static let charcoal = Color(hex: 0x111317)
    static let dark = Color(hex: 0x22262B)
    static let platinum = Color(hex: 0xDDE3EB)
    /// steel-blue deep enough for text on glacier backgrounds
    static let accentStrong = Color(hex: 0x3F5F8C)
    static let heroText = Color(hex: 0xF2F5F9)
    static let heroTextDim = Color(hex: 0xA7B3C3)
    static let danger = Color(hex: 0xC4333B)
    static let warn = Color(hex: 0x8A5B00)
    static let warnSoft = Color(hex: 0xD69600).opacity(0.14)

    static let radius: CGFloat = 22
    static let minTouch: CGFloat = 56            // project rule: touch targets at least 56 pt
}

extension Color {
    init(hex: UInt32) {
        self.init(.sRGB, red: Double((hex >> 16) & 0xFF) / 255, green: Double((hex >> 8) & 0xFF) / 255,
                  blue: Double(hex & 0xFF) / 255, opacity: 1)
    }
}

/// White glass card with the fine glacier border.
struct GlassCard<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 14) { content }
            .padding(20)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: Glass.radius, style: .continuous).fill(Glass.surface.opacity(0.86)))
            .overlay(RoundedRectangle(cornerRadius: Glass.radius, style: .continuous).stroke(Glass.border, lineWidth: 1))
            .shadow(color: Glass.titanium.opacity(0.06), radius: 18, y: 8)
    }
}

/// Steel-blue filled button with charcoal text, at least 56 pt high.
struct GlassButtonStyle: ButtonStyle {
    var prominent = true
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.title3.weight(.semibold))
            .foregroundStyle(prominent ? Glass.charcoal : Glass.accentStrong)
            .frame(maxWidth: .infinity, minHeight: Glass.minTouch)
            .background(RoundedRectangle(cornerRadius: 18, style: .continuous)
                .fill(prominent ? Glass.steel : Glass.ice))
            .opacity(configuration.isPressed ? 0.82 : 1)
    }
}

/// Glacier page background (two-tone).
struct GlacierBackground: View {
    var body: some View {
        LinearGradient(colors: [Glass.bg2, Glass.bg], startPoint: .top, endPoint: .bottom).ignoresSafeArea()
    }
}
