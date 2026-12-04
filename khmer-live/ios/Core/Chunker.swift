// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Core/Chunker.swift — targets: KhmerLive app, KhmerLiveCoreTests. Foundation only.
// Port of the recording cutter in WhisperHttpStt (app/src/engine/phpProviders.ts), pace "balanced":
//   • measure loudness in 100 ms windows (RMS > 0.008 counts as sound);
//   • end the recording at a pause (≥ 400 ms quiet once it is ≥ 2.5 s long), or at any 1.5 s pause;
//   • nobody pauses → at 6 s cut at the quietest 100 ms of the last 1.5 s, so a word is not split;
//   • a recording with < 300 ms of sound, or shorter than 0.4 s, is thrown away (silence);
//   • when the server says the free daily allowance is running low, recordings get longer
//     (`stretch`), exactly as the PWA does.
//
// Memory: the cutter holds ONE recording, at most 25 s × 32 000 bytes = 800 kB (192 kB at the
// normal 6 s). That matters in the broadcast extension, which the system is reported to kill above
// about 50 MB.
//
// Not thread-safe: call from one serial queue.

import Foundation

struct Chunker {
    static let bytesPerSecond = 32_000          // 16 kHz × 2 bytes
    static let window = 3_200                    // 100 ms

    var maxSeconds = 6.0
    var minSeconds = 2.5
    var pauseMs = 400
    /// 1 normally; 1.4 / 2 / 3 when few free recognition requests remain today.
    var stretch = 1.0

    private var buf = Data()
    private var tail = Data()                    // bytes not yet forming a full 100 ms window
    private var voicedMs = 0
    private var quietMs = 0

    private var limMax: Double { min(25, maxSeconds * stretch) }
    private var limMin: Double { min(10, minSeconds * stretch) }

    /// RMS of PCM16LE samples in 0…1.
    static func energy(_ d: Data, _ from: Int, _ to: Int) -> Double {
        var sum = 0.0, n = 0
        d.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            var i = from & ~1
            while i + 1 < to {
                let v = Double(Int16(littleEndian: raw.loadUnaligned(fromByteOffset: i, as: Int16.self))) / 32768
                sum += v * v; n += 1; i += 2
            }
        }
        return n > 0 ? (sum / Double(n)).squareRoot() : 0
    }

    /// Feed 16 kHz mono PCM16LE. Returns zero or one finished recording (raw PCM, no header).
    mutating func write(_ pcm: Data) -> Data? {
        buf.append(pcm)
        tail.append(pcm)
        while tail.count >= Chunker.window {
            if Chunker.energy(tail, 0, Chunker.window) > 0.008 { voicedMs += 100; quietMs = 0 } else { quietMs += 100 }
            tail.removeFirst(Chunker.window)
        }
        let seconds = Double(buf.count) / Double(Chunker.bytesPerSecond)
        if (quietMs >= pauseMs && seconds >= limMin) || quietMs >= 1500 { return flush(upTo: nil) }
        if seconds >= limMax {
            // quietest 100 ms window in the last 1.5 s
            var best = buf.count, bestE = Double.infinity
            var o = max(0, buf.count - Int(1.5 * Double(Chunker.bytesPerSecond))) & ~1
            while o + Chunker.window <= buf.count - Chunker.window {
                let e = Chunker.energy(buf, o, o + Chunker.window)
                if e < bestE { bestE = e; best = o + Chunker.window / 2 }
                o += Chunker.window
            }
            let keepVoice = voicedMs
            let out = flush(upTo: best & ~1)
            voicedMs = min(keepVoice, 300)       // the remainder starts the next recording
            return out
        }
        return nil
    }

    /// Call when capture stops, so the last words are not lost.
    mutating func finish() -> Data? { buf.isEmpty ? nil : flush(upTo: nil) }

    private mutating func flush(upTo: Int?) -> Data? {
        let cut = min(upTo ?? buf.count, buf.count)
        let part = buf.prefix(cut)
        let rest = buf.suffix(from: buf.startIndex + cut)
        let hadVoice = voicedMs >= 300
        buf = Data(rest)                          // re-base indices at 0
        if upTo == nil { tail.removeAll(keepingCapacity: true) }
        voicedMs = 0; quietMs = 0
        guard hadVoice, part.count >= Int(0.4 * Double(Chunker.bytesPerSecond)) else { return nil }
        return Data(part)
    }
}
