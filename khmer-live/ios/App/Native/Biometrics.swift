// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Native/Biometrics.swift — target: KhmerLive.
//
// Bridge methods authenticate(id, titleKm) and canAuthenticate(). A web page inside a WKWebView
// cannot call Face ID itself, so the lock screen of the web app asks native code.
// Policy .deviceOwnerAuthentication [V]: "biometry, Apple Watch, or the device passcode" — Face ID
// first, the phone's passcode as fallback, exactly like Android's "biometric or device credential".
// Requires NSFaceIDUsageDescription in Info.plist [V] (set in project.yml, Khmer + English).
//
// canAuthenticate() on iOS: 'yes' when Face ID/Touch ID or a passcode can be used;
// 'none_enrolled' when the phone has no passcode; 'unavailable' otherwise. ('no_hardware' is not
// reported: every iPhone has at least the passcode.)

import LocalAuthentication

@MainActor
final class Biometrics {
    func canAuthenticate() -> String {
        var error: NSError?
        if LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) { return "yes" }
        if let e = error as? LAError, e.code == .passcodeNotSet { return "none_enrolled" }
        return "unavailable"
    }

    /// `done(ok, error)` on the main thread. error: "" | cancelled | failed | not_available | <code>.
    func authenticate(reason: String, done: @escaping (Bool, String) -> Void) {
        let ctx = LAContext()
        ctx.localizedCancelTitle = "បោះបង់"                 // Cancel
        let text = reason.isEmpty ? "ដោះសោ Khmer Live" : reason   // Unlock Khmer Live
        var error: NSError?
        guard ctx.canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) else { done(false, "not_available"); return }
        ctx.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: text) { ok, err in
            let code: String
            if ok { code = "" }
            else if let e = err as? LAError {
                switch e.code {
                case .userCancel, .appCancel, .systemCancel: code = "cancelled"
                case .authenticationFailed: code = "failed"
                default: code = "la_\(e.code.rawValue)"
                }
            } else { code = "failed" }
            DispatchQueue.main.async { done(ok, code) }
        }
    }
}
