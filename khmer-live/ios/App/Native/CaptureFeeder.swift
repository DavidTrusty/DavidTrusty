// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Native/CaptureFeeder.swift — target: KhmerLive. (Ported from the former ios-poc/, ReplayKit parts removed.)
//
// Other apps' sound (ScreenCaptureKit `.audio` sample buffers) → 16 kHz mono PCM16 → Chunker →
// Pipeline. `feed` is called on ScreenCaptureSource's one serial audio queue. Audio is held only
// until its recording has been sent; nothing is written to disk (project rule 5).

import AVFoundation
import CoreMedia

final class KLLocked<T>: @unchecked Sendable {
    private var value: T
    private let lock = NSLock()
    init(_ v: T) { value = v }
    func get() -> T { lock.lock(); defer { lock.unlock() }; return value }
    func set(_ v: T) { lock.lock(); value = v; lock.unlock() }
    func update(_ f: (inout T) -> Void) { lock.lock(); f(&value); lock.unlock() }
}

final class CaptureFeeder: @unchecked Sendable {
    struct Diagnostics { var soundBuffers = 0; var silentBuffers = 0; var silentRun = 0.0; var inputFormat = "-" }

    let pipeline: Pipeline
    private let converter = PCM16Converter()
    private var chunker = Chunker()               // audio queue only
    private let stretch = KLLocked(1.0)
    private let diag = KLLocked(Diagnostics())
    /// While paused, incoming sound is dropped (not buffered): resuming starts fresh.
    let paused = KLLocked(false)

    init(pipeline: Pipeline) { self.pipeline = pipeline }

    var diagnostics: Diagnostics { diag.get() }
    /// True after 20 s of exactly-zero samples: the app in front does not let its sound through
    /// (reported for call audio), protected content, or nothing is playing.
    var looksBlocked: Bool { diag.get().silentRun >= 20 }

    func feed(_ sample: CMSampleBuffer) {
        guard let pcm = converter.convert(sample) else { return }
        let seconds = Double(pcm.count) / Double(Chunker.bytesPerSecond)
        let silent = pcm.allSatisfy { $0 == 0 }
        let fmt = converter.lastInputDescription
        diag.update { d in
            if silent { d.silentBuffers += 1; d.silentRun += seconds } else { d.soundBuffers += 1; d.silentRun = 0 }
            d.inputFormat = fmt
        }
        if paused.get() { return }
        chunker.stretch = stretch.get()
        if let recording = chunker.write(pcm) { send(recording) }
    }

    /// Call on the audio queue (or after capture stopped) so the last words are not lost.
    func finish() { if let last = chunker.finish() { send(last) } }

    private func send(_ recording: Data) {
        let p = pipeline, s = stretch
        Task { s.set(await p.submit(recording)) }
    }
}
