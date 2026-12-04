// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Native/MeetingKeepAlive.swift — target: KhmerLive.
//
// Bridge methods startMeetingService(titleKm) / stopMeetingService(), called by the web app while it
// records a meeting with the microphone (getUserMedia inside the WKWebView).
//
// WHAT THIS DOES — honestly limited:
//   1. Keeps the screen awake (isIdleTimerDisabled) for the length of the meeting, so the phone
//      does not lock itself while it lies on the table. This is the part that is expected to work.
//   2. Asks iOS for a short grace period (beginBackgroundTask) when the person switches away, and
//      the app declares the `audio` background mode.
// WHAT IT CANNOT PROMISE: the microphone capture belongs to WebKit, not to this code. Developers
// report that a WKWebView's microphone is muted shortly after the app goes to the background, even
// with the `audio` background mode, while native AVAudioSession capture keeps working [R — Apple
// forum threads 698961, 689182; no Apple answer]. So: recording is expected to PAUSE when the person
// leaves Khmer Live or locks the phone, and to resume when they return (the web app receives the
// 'resume' event and must show that a part may be missing — rule 4). A dependable background meeting
// recorder would need native microphone capture feeding the web app — not in bridge version 1.
// To be measured on a real iPhone (ios/README.md, test 6).

import UIKit

@MainActor
final class MeetingKeepAlive {
    private(set) var isRunning = false
    private var title = ""
    private var task: UIBackgroundTaskIdentifier = .invalid
    private var observer: NSObjectProtocol?

    func start(title: String) {
        self.title = title
        isRunning = true
        UIApplication.shared.isIdleTimerDisabled = true
        if observer == nil {
            observer = NotificationCenter.default.addObserver(forName: UIApplication.didEnterBackgroundNotification,
                                                              object: nil, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.enteredBackground() }
            }
        }
    }

    func stop() {
        isRunning = false
        UIApplication.shared.isIdleTimerDisabled = false
        endTask()
        if let o = observer { NotificationCenter.default.removeObserver(o); observer = nil }
    }

    func returnedToForeground() {
        endTask()
        if isRunning { UIApplication.shared.isIdleTimerDisabled = true }
    }

    private func enteredBackground() {
        guard isRunning, task == .invalid else { return }
        task = UIApplication.shared.beginBackgroundTask(withName: "meeting") { [weak self] in
            MainActor.assumeIsolated { self?.endTask() }
        }
    }

    private func endTask() {
        if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
    }
}
