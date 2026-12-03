// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// KhmerLive/ScreenCaptureSource.swift — target: KhmerLive (app) only. Needs the iOS 27 SDK (Xcode 27).
//
// ScreenCaptureKit route — the RECOMMENDED one on iOS/iPadOS 27.2 and later.
// Apple's documentation (read 3 Dec 2026): ScreenCaptureKit is available on iOS 27; "ScreenCaptureKit
// replaces ReplayKit for screen streaming and mirroring. A broadcast extension is no longer
// necessary"; the system picker SCContentSharingPicker is the way to let the person start; the
// `screen-capture` background mode keeps the stream running while the app is not in front;
// SCStreamConfiguration offers capturesAudio, sampleRate (8/16/24/48 kHz), channelCount (1/2) and
// excludesCurrentProcessAudio ("exclude audio from your app during capture").
//
// With this route everything runs in the app: no extension, no 50 MB ceiling, no App Group hand-off,
// no silent keep-alive audio — and our own Khmer voice is excluded from what we hear.
//
// From developer-forum reports, NOT confirmed by us:
//   • excludesCurrentProcessAudio did nothing on iOS 27.0 and was reported fixed in 27.2 beta 2 —
//     hence the 27.2 gate in AppModel;
//   • media playback from another app arrived as real audio, while call audio (Zoom, Teams)
//     arrived as silence;
//   • whether the stream survives locking the screen: asked on the forum, unanswered.
//
// The API spellings below are taken from Apple's sample description "Capturing screen content on
// iOS" and the reference pages; the sample project itself could not be downloaded.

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
    /// Called on the main queue: true when capture started; false + reason when it ended or failed.
    var onRunning: ((Bool, String?) -> Void)?

    /// Shows Apple's content-sharing picker. The person chooses the whole display and confirms;
    /// only then does the system hand us a filter. An app cannot skip this step.
    func present() {
        var config = SCContentSharingPickerConfiguration()
        config.showsMicrophoneControl = false           // the microphone is never used
        picker.defaultConfiguration = config
        picker.add(self)
        picker.isActive = true
        picker.present()
    }

    func stop() {
        let s = stream; stream = nil
        s?.stopCapture { _ in }
        picker.remove(self)
        picker.isActive = false
    }

    // ---- SCContentSharingPickerObserver ------------------------------------------------------------
    func contentSharingPicker(_ picker: SCContentSharingPicker, didUpdateWith filter: SCContentFilter, for stream: SCStream?) {
        Task { await start(with: filter) }
    }
    func contentSharingPicker(_ picker: SCContentSharingPicker, didCancelFor stream: SCStream?) {
        DispatchQueue.main.async { self.onRunning?(false, "cancelled") }
    }
    func contentSharingPickerStartDidFailWithError(_ error: Error) {
        DispatchQueue.main.async { self.onRunning?(false, "picker: \(error.localizedDescription)") }
    }

    private func start(with filter: SCContentFilter) async {
        if let old = stream { stream = nil; try? await old.stopCapture() }
        let config = SCStreamConfiguration()
        config.capturesAudio = true                     // off by default
        config.sampleRate = 16_000                      // documented values: 8000, 16000, 24000, 48000
        config.channelCount = 1                         // documented values: 1 or 2
        config.excludesCurrentProcessAudio = true       // do not hear our own Khmer voice
        // We do not want pictures at all. Whether iOS accepts an audio-only stream is unknown, so a
        // screen output is attached as in Apple's sample and its frames are discarded; ask for as
        // few and as small as possible. (Property availability on iOS to be checked at compile time.)
        config.minimumFrameInterval = CMTime(value: 1, timescale: 1)
        config.width = 64; config.height = 64
        config.queueDepth = 3

        let s = SCStream(filter: filter, configuration: config, delegate: self)
        do {
            try s.addStreamOutput(self, type: .screen, sampleHandlerQueue: videoQueue)
            try s.addStreamOutput(self, type: .audio, sampleHandlerQueue: audioQueue)
            try await s.startCapture()
            stream = s
            DispatchQueue.main.async { self.onRunning?(true, nil) }
        } catch {
            DispatchQueue.main.async { self.onRunning?(false, "start: \(error.localizedDescription)") }
        }
    }

    // ---- SCStreamOutput ----------------------------------------------------------------------------
    func stream(_ stream: SCStream, didOutputSampleBuffer sampleBuffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio, sampleBuffer.isValid else { return }   // video frames: dropped, never copied
        onAudio?(sampleBuffer)
    }

    // ---- SCStreamDelegate --------------------------------------------------------------------------
    func stream(_ stream: SCStream, didStopWithError error: Error) {
        // Documented codes include userStopped, systemStoppedStream and missingBackgroundMode.
        self.stream = nil
        let code = (error as NSError).code
        DispatchQueue.main.async { self.onRunning?(false, "stopped (\(code)): \(error.localizedDescription)") }
    }
}
