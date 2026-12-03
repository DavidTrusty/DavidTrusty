// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// KhmerLiveBroadcast/SampleHandler.swift — target: KhmerLiveBroadcast (Broadcast Upload Extension).
//
// ReplayKit route, for iPhones/iPads on iOS 17–26. (Apple's documentation marks
// RPBroadcastSampleHandler, RPSampleBufferType.audioApp and RPSystemBroadcastPickerView as
// deprecated in iOS 27 in favour of ScreenCaptureKit — see ScreenCaptureSource.swift.)
//
// The extension does the listening and the network work, because it is the process the system keeps
// running during a broadcast:
//   `.audioApp` buffers → 16 kHz mono PCM16 → pause-aware recordings (≤ 6 s) → api/transcribe.php
//   → api/translate.php → Khmer line → App Group file + Darwin notification → the app speaks it.
// It plays no sound itself and never touches video frames (they are dropped on arrival, uncopied),
// to stay far below the extension memory ceiling (reported as about 50 MB; not in Apple's docs).
//
// Documented by Apple: ReplayKit calls these methods serially, never two at once, and the sample
// buffer is valid only until processSampleBuffer returns — so it is converted (copied) right there.

import ReplayKit
import CoreMedia

final class SampleHandler: RPBroadcastSampleHandler {
    private var feeder: CaptureFeeder?
    private var api: KLApi?
    private let observer = SharedBus.Observer()
    private let state = KLLocked(KLStatus())
    private var timer: DispatchSourceTimer?
    private var finished = false

    private func fail(_ khmer: String, _ english: String) {
        guard !finished else { return }
        finished = true
        // The system shows this text in an alert when the broadcast ends.
        finishBroadcastWithError(NSError(domain: "KhmerLive", code: 1, userInfo: [NSLocalizedDescriptionKey: "\(khmer)\n\(english)"]))
    }

    private func update(_ change: (inout KLStatus) -> Void) {
        var s = state.get(); change(&s); state.set(s)
        SharedBus.writeStatus(s)
    }

    override func broadcastStarted(withSetupInfo setupInfo: [String: NSObject]?) {
        guard KeychainStore.loadToken() != nil, let api = KLApi() else {
            fail("សូមបើកកម្មវិធី Khmer Live ហើយបញ្ចូលលេខកូដជាមុនសិន។", "Open Khmer Live and enter the access code first.")
            return
        }
        self.api = api
        SharedBus.clearQueue()

        let stateBox = state
        let pipeline = Pipeline(api: api,
            emit: { line in SharedBus.post(line) },
            onState: { [weak self] code, resetAt in
                var s = stateBox.get(); s.state = code; s.resetAt = resetAt; stateBox.set(s)
                SharedBus.writeStatus(s)
                // a used-up free allowance (or a removed access code) ends the broadcast with the reason
                switch code {
                case "free_exhausted", "limit_reached":
                    self?.fail("ចំនួនប្រើឥតគិតថ្លៃអស់ហើយ។ កម្មវិធីមិនប្តូរទៅសេវាបង់ប្រាក់ដោយខ្លួនឯងទេ។", "The free allowance is used up. The app never switches to a paid service by itself.")
                case "unauthorized", "not_approved", "stt_failed":
                    self?.fail("មិនអាចបន្តបានទេ។", "Cannot continue (\(code)).")
                default: break
                }
            })
        feeder = CaptureFeeder(pipeline: pipeline)
        update { $0 = KLStatus(); $0.running = true; $0.state = "listening" }

        // The server decides the engines. This proof of concept only knows the free recording-based
        // recogniser; and it refuses to run on a server without real providers, so that simulated
        // output can never be mistaken for a translation (project rule 2).
        Task { [weak self] in
            do {
                let info = try await api.startSession()
                if info.simulated || info.stt != "whisper" || info.translate != "server" {
                    self?.fail("ម៉ាស៊ីនមេមិនទាន់រៀបចំរួចទេ។", "The server has no real recognition/translation provider for this route (stt=\(info.stt), simulated=\(info.simulated)).")
                }
            } catch let e as KLApiError {
                if e.isFinal { self?.fail("មិនអាចចាប់ផ្តើមបានទេ។", "Cannot start: \(e.code).") }
                // a network hiccup at start is not fatal: the first transcribe call will tell
            } catch {}
        }

        // The app asks for a stop through a Darwin notification (its Stop button).
        observer.on(KLConfig.noteStop) { [weak self] in
            self?.fail("បានបញ្ឈប់ការបកប្រែ។", "Translation stopped.")
        }

        // Every 20 s: report listening time (the server's usage page) and refresh the diagnostics.
        let t = DispatchSource.makeTimerSource(queue: .global(qos: .utility))
        t.schedule(deadline: .now() + 20, repeating: 20)
        t.setEventHandler { [weak self] in
            guard let self, let feeder = self.feeder else { return }
            self.update {
                $0.inputFormat = feeder.inputFormat
                $0.nonSilentBuffers = feeder.soundBuffers; $0.silentBuffers = feeder.silentBuffers
                if feeder.looksBlocked, $0.state == "listening" { $0.state = "no_sound" }
                else if !feeder.looksBlocked, $0.state == "no_sound" { $0.state = "listening" }
            }
            Task {
                let secs = await feeder.pipeline.takeListenSeconds()
                let sent = await feeder.pipeline.recordingsSent
                self.update { $0.recordingsSent = sent }
                if secs > 0 { try? await api.reportUsage(listenSeconds: secs, azureTtsChars: 0) }
            }
        }
        t.resume()
        timer = t
    }

    override func processSampleBuffer(_ sampleBuffer: CMSampleBuffer, with sampleBufferType: RPSampleBufferType) {
        // Only the sound of the apps. Video and microphone buffers are ignored immediately.
        guard sampleBufferType == .audioApp, !finished else { return }
        feeder?.feed(sampleBuffer)
    }

    override func broadcastPaused() { update { $0.state = "paused" } }
    override func broadcastResumed() { update { $0.state = "listening" } }

    override func broadcastFinished() {
        finished = true
        timer?.cancel(); timer = nil
        feeder?.finish()
        let p = feeder?.pipeline
        feeder = nil
        update { $0.running = false; if $0.state == "listening" || $0.state == "translating" || $0.state == "paused" { $0.state = "idle" } }
        // The process is torn down shortly after this returns; whatever is still in flight is lost.
        Task { await p?.stop() }
    }
}
