// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Native/ScreenCaptureSource.swift — target: KhmerLive. Needs the iOS 27 SDK (Xcode 27).
// Compiled only when the build setting KL_SCREEN_CAPTURE is active (project.yml sets it); remove
// it from SWIFT_ACTIVE_COMPILATION_CONDITIONS to build with an older Xcode (media route then
// reports "unsupported_build").
//
// Hears the sound of the other apps (YouTube, TikTok, …) after the person agrees in Apple's
// content-sharing picker. Re-checked in Apple's documentation on 4 Dec 2026 [V]:
//   • ScreenCaptureKit: iOS/iPadOS 27.0+. "ScreenCaptureKit replaces ReplayKit for screen streaming
//     and mirroring. A broadcast extension is no longer necessary." Use SCContentSharingPicker;
//     background capture needs the matching background mode (`screen-capture`: "The app captures and
//     streams screen content while in the background").
//   • SCStreamConfiguration on iOS 27: capturesAudio, sampleRate, channelCount,
//     excludesCurrentProcessAudio, width, height. NOT on iOS: minimumFrameInterval and queueDepth
//     (macOS / Mac Catalyst only) — the ios-poc used them; removed here.
//   • SCContentSharingPicker on iOS 27: shared, isActive, isAvailable, add/remove(observer),
//     defaultConfiguration, present(), presentForCurrentApplication(); its configuration offers
//     showsMicrophoneControl / showsCameraControl (allowedPickerModes is macOS only).
//   • Error codes include userStopped, userDeclined, systemStoppedStream, missingBackgroundMode,
//     failedToStartAudioCapture.
// Forum reports, not confirmed by Apple [R]: excludesCurrentProcessAudio had no effect on 27.0 and
// works from 27.2 beta 2 (hence the 27.2 gate in MediaController); media apps' sound arrived as
// real audio, call audio (Zoom, Teams) as all-zero buffers; behaviour when the screen locks is
// unanswered (thread from October 2026, still no reply on 4 Dec 2026).

#if KL_SCREEN_CAPTURE
import ScreenCaptureKit
import AVFoundation

@available(iOS 27.0, *)
final class ScreenCaptureSource: NSObject, SCContentSharingPickerObserver, SCStreamOutput, SCStreamDelegate {
    private let picker = SCContentSharingPicker.shared
    private var stream: SCStream?
    private let audioQueue = DispatchQueue(label: "khmerlive.capture.audio")
    private let videoQueue = DispatchQueue(label: "khmerlive.capture.video")

    /// Called on `audioQueue` for every audio buffer of the other apps.
    var onAudio: ((CMSampleBuffer) -> Void)?
    /// Called on the main queue: true when capture started; false + reason code when it ended.
    var onRunning: ((Bool, String) -> Void)?
    /// Called on `audioQueue` after the stream has stopped, to flush the last recording.
    var onFinished: (() -> Void)?

    /// Shows Apple's content-sharing picker for the whole display. Only after the person confirms
    /// does the system hand over a filter. An app cannot skip or pre-answer this step.
    func present() {
        guard picker.isAvailable else { DispatchQueue.main.async { self.onRunning?(false, "picker_unavailable") }; return }
        var config = SCContentSharingPickerConfiguration()
        config.showsMicrophoneControl = false           // the microphone is never used here
        config.showsCameraControl = false
        picker.defaultConfiguration = config
        picker.add(self)
        picker.isActive = true
        picker.present()
    }

    func stop() {
        let s = stream; stream = nil
        s?.stopCapture { [weak self] _ in self?.audioQueue.async { self?.onFinished?() } }
        picker.remove(self)
        picker.isActive = false
    }

    // MARK: SCContentSharingPickerObserver

    func contentSharingPicker(_ picker: SCContentSharingPicker, didUpdateWith filter: SCContentFilter, for stream: SCStream?) {
        Task { await start(with: filter) }
    }
    func contentSharingPicker(_ picker: SCContentSharingPicker, didCancelFor stream: SCStream?) {
        DispatchQueue.main.async { self.onRunning?(false, "cancelled") }
    }
    func contentSharingPickerStartDidFailWithError(_ error: Error) {
        DispatchQueue.main.async { self.onRunning?(false, "picker_failed") }
    }

    private func start(with filter: SCContentFilter) async {
        if let old = stream { stream = nil; try? await old.stopCapture() }
        let config = SCStreamConfiguration()
        config.capturesAudio = true                     // off by default
        config.sampleRate = 16_000                      // what api/transcribe.php wants
        config.channelCount = 1
        config.excludesCurrentProcessAudio = true       // do not hear our own Khmer voice
        // Pictures are not wanted. Whether iOS accepts a stream without a screen output is unknown,
        // so a tiny screen output is attached (as in Apple's sample) and its frames are dropped.
        config.width = 64
        config.height = 64

        let s = SCStream(filter: filter, configuration: config, delegate: self)
        do {
            try s.addStreamOutput(self, type: .screen, sampleHandlerQueue: videoQueue)
            try s.addStreamOutput(self, type: .audio, sampleHandlerQueue: audioQueue)
            try await s.startCapture()
            stream = s
            DispatchQueue.main.async { self.onRunning?(true, "") }
        } catch {
            DispatchQueue.main.async { self.onRunning?(false, ScreenCaptureSource.code(error)) }
        }
    }

    // MARK: SCStreamOutput

    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, sampleBuffer.isValid else { return }   // video frames: dropped, never copied
        onAudio?(sampleBuffer)
    }

    // MARK: SCStreamDelegate

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        self.stream = nil
        audioQueue.async { self.onFinished?() }
        let c = ScreenCaptureSource.code(error)
        DispatchQueue.main.async { self.onRunning?(false, c) }
    }

    static func code(_ error: Error) -> String {
        guard let e = error as? SCStreamError else { return "capture_failed" }
        switch e.code {
        case .userStopped: return "user_stopped"
        case .userDeclined: return "user_declined"
        case .systemStoppedStream: return "system_stopped"
        case .missingBackgroundMode: return "missing_background_mode"
        case .failedToStartAudioCapture: return "audio_capture_failed"
        default: return "capture_failed_\(e.code.rawValue)"
        }
    }
}
#endif
