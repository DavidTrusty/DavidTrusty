// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Tests/ChunkerTests.swift — target: KhmerLiveCoreTests (no UIKit, no host app).

import XCTest

final class ChunkerTests: XCTestCase {
    /// `ms` milliseconds of 16 kHz PCM16LE: a 440 Hz tone at `amp` (0 = digital silence).
    static func pcm(ms: Int, amp: Double) -> Data {
        let n = 16 * ms
        var d = Data(capacity: n * 2)
        for i in 0..<n {
            let v = Int16(max(-32767, min(32767, amp * 32767 * sin(2 * Double.pi * 440 * Double(i) / 16_000))))
            withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) }
        }
        return d
    }

    /// Feeds in 20 ms pieces, as the capture would, and collects finished recordings.
    static func run(_ c: inout Chunker, _ d: Data) -> [Data] {
        var out: [Data] = []
        var i = 0
        while i < d.count {
            let end = min(d.count, i + 640)
            if let r = c.write(d.subdata(in: i..<end)) { out.append(r) }
            i = end
        }
        return out
    }

    func testEnergyOfSilenceAndTone() {
        XCTAssertEqual(Chunker.energy(Self.pcm(ms: 100, amp: 0), 0, 3_200), 0)
        let e = Chunker.energy(Self.pcm(ms: 100, amp: 0.5), 0, 3_200)
        XCTAssertEqual(e, 0.5 / 2.0.squareRoot(), accuracy: 0.01)          // RMS of a sine
    }

    func testSilenceProducesNothing() {
        var c = Chunker()
        XCTAssertTrue(Self.run(&c, Self.pcm(ms: 10_000, amp: 0)).isEmpty)
        XCTAssertNil(c.finish())
    }

    func testPauseAfterMinimumLengthEndsRecording() {
        var c = Chunker()
        let speech = Self.pcm(ms: 3_000, amp: 0.3) + Self.pcm(ms: 500, amp: 0)
        let out = Self.run(&c, speech)
        XCTAssertEqual(out.count, 1)
        // cut after the 400 ms pause was detected: 3.4 s ± one feed piece
        XCTAssertEqual(Double(out[0].count) / 32_000, 3.4, accuracy: 0.05)
    }

    func testShortPauseBeforeMinimumDoesNotCut() {
        var c = Chunker()
        let out = Self.run(&c, Self.pcm(ms: 1_000, amp: 0.3) + Self.pcm(ms: 500, amp: 0) + Self.pcm(ms: 500, amp: 0.3))
        XCTAssertTrue(out.isEmpty)
    }

    func testNonStopSpeechIsCutNearSixSecondsAtQuietestPoint() {
        var c = Chunker()
        // continuous speech with one slightly quieter 100 ms window at 5.3 s
        let d = Self.pcm(ms: 5_300, amp: 0.3) + Self.pcm(ms: 100, amp: 0.05) + Self.pcm(ms: 2_000, amp: 0.3)
        let out = Self.run(&c, d)
        XCTAssertEqual(out.count, 1)
        let secs = Double(out[0].count) / 32_000
        XCTAssertEqual(secs, 5.35, accuracy: 0.06, "cut in the middle of the quiet window")
        XCTAssertEqual(out[0].count % 2, 0, "never split a sample")
    }

    func testStretchMakesRecordingsLonger() {
        var c = Chunker()
        c.stretch = 2
        let out = Self.run(&c, Self.pcm(ms: 11_000, amp: 0.3))
        XCTAssertEqual(out.count, 0, "limit is 12 s with stretch 2")
        var d = Chunker()
        XCTAssertGreaterThanOrEqual(Self.run(&d, Self.pcm(ms: 11_000, amp: 0.3)).count, 1, "limit is 6 s without stretch")
    }

    func testTooLittleVoiceIsDropped() {
        var c = Chunker()
        let out = Self.run(&c, Self.pcm(ms: 200, amp: 0.3) + Self.pcm(ms: 1_600, amp: 0))
        XCTAssertTrue(out.isEmpty, "200 ms of sound is below the 300 ms minimum")
    }

    func testFinishReturnsTail() {
        var c = Chunker()
        _ = Self.run(&c, Self.pcm(ms: 1_500, amp: 0.3))
        let last = c.finish()
        XCTAssertNotNil(last)
        XCTAssertEqual(last?.count, 48_000)
        XCTAssertNil(c.finish())
    }

    func testOrderAndNoBytesLostOrDuplicated() {
        // Three utterances separated by pauses: every voiced byte appears exactly once, in order.
        var c = Chunker()
        var d = Data()
        for amp in [0.2, 0.3, 0.4] { d += Self.pcm(ms: 3_000, amp: amp) + Self.pcm(ms: 600, amp: 0) }
        var out = Self.run(&c, d)
        if let tail = c.finish() { out.append(tail) }
        XCTAssertEqual(out.count, 3)
        let rms = out.map { Chunker.energy($0, 0, 32_000) }
        XCTAssertLessThan(rms[0], rms[1]); XCTAssertLessThan(rms[1], rms[2])
        XCTAssertLessThanOrEqual(out.reduce(0) { $0 + $1.count }, d.count)
    }
}
