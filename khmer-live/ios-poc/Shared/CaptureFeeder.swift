// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// Shared/CaptureFeeder.swift — target membership: app AND extension.
//
// The part both capture routes share: system audio sample buffer → 16 kHz mono PCM16 → Chunker →
// Pipeline. Used by the broadcast extension (ReplayKit, iOS ≤ 26) and by ScreenCaptureSource in the
// app (ScreenCaptureKit, iOS 27.2+).
//
// `feed` must always be called from the same serial context (ReplayKit calls processSampleBuffer
// serially; ScreenCaptureSource uses one serial queue). Audio is held only until its recording has
// been sent; nothing is written to disk (project rule 5).

import AVFoundation
import CoreMedia

final class KLLocked<T>: @unchecked Sendable {
    private var value: T
    private let lock = NSLock()
    init(_ v: T) { value = v }
    func get() -> T { lock.lock(); defer { lock.unlock() }; return value }
    func set(_ v: T) { lock.lock(); value = v; lock.unlock() }
}

final class CaptureFeeder {
    let pipeline: Pipeline
    private let converter = PCM16Converter()
    private var chunker = Chunker()
    private let stretch = KLLocked(1.0)

    // Diagnostics for the first-run test: does this source deliver sound at all?
    private(set) var soundBuffers = 0
    private(set) var silentBuffers = 0
    private var silentRun = 0.0                    // seconds of exact digital silence in a row
    var inputFormat: String { converter.lastInputDescription }
    /// True after 20 s of exactly-zero samples: the app in front is not letting its sound through
    /// (reported for protected video and for calls) or nothing is playing.
    var looksBlocked: Bool { silentRun >= 20 }

    init(pipeline: Pipeline) { self.pipeline = pipeline }

    func feed(_ sample: CMSampleBuffer) {
        guard let pcm = converter.convert(sample) else { return }
        let seconds = Double(pcm.count) / Double(Chunker.bytesPerSecond)
        if pcm.allSatisfy({ $0 == 0 }) { silentBuffers += 1; silentRun += seconds } else { soundBuffers += 1; silentRun = 0 }
        chunker.stretch = stretch.get()
        if let recording = chunker.write(pcm) { send(recording) }
    }

    func finish() {
        if let last = chunker.finish() { send(last) }
    }

    private func send(_ recording: Data) {
        let p = pipeline, s = stretch
        Task { s.set(await p.submit(recording)) }
    }
}
