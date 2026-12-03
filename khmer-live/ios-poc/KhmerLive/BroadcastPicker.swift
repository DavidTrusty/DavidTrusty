// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// KhmerLive/BroadcastPicker.swift — target: KhmerLive (app) only. ReplayKit route (iOS ≤ 26).
//
// Apple's RPSystemBroadcastPickerView is the only way for an app to offer "start a system-wide
// broadcast": the USER taps Apple's button and then confirms "Start Broadcast" on Apple's sheet.
// An app cannot start a broadcast by itself. `preferredExtension` limits the sheet to our extension
// and `showsMicrophoneButton = false` hides the microphone switch (both documented).
// The view is laid over our own big Start label so the person presses "one button"; the tap still
// goes to Apple's control — no synthetic touch is sent.

import SwiftUI
import ReplayKit

struct BroadcastPicker: UIViewRepresentable {
    func makeUIView(context: Context) -> RPSystemBroadcastPickerView {
        let v = RPSystemBroadcastPickerView(frame: CGRect(x: 0, y: 0, width: 280, height: 88))
        v.preferredExtension = KLConfig.broadcastExtensionBundleId
        v.showsMicrophoneButton = false
        v.accessibilityIdentifier = "start-broadcast"
        // Make Apple's button fill the area and hide its small icon so our label shows through.
        // (Relies on the picker containing a UIButton — true in every iOS release so far, not documented.)
        for case let b as UIButton in v.subviews {
            b.frame = v.bounds
            b.autoresizingMask = [.flexibleWidth, .flexibleHeight]
            b.setImage(nil, for: .normal)
            b.imageView?.isHidden = true
        }
        return v
    }
    func updateUIView(_ uiView: RPSystemBroadcastPickerView, context: Context) {}
}
