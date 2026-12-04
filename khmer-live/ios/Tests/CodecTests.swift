// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Tests/CodecTests.swift — target: KhmerLiveCoreTests. WAV writer, translate stream, API errors.

import XCTest

final class WavWriterTests: XCTestCase {
    func testHeaderMatchesWhatTranscribePhpExpects() {
        let pcm = Data(repeating: 7, count: 32_000)            // 1 s
        let w = WavWriter.wav(pcm16le: pcm)
        XCTAssertEqual(w.count, 44 + 32_000)
        XCTAssertEqual(String(decoding: w.prefix(4), as: UTF8.self), "RIFF")
        XCTAssertEqual(String(decoding: w.subdata(in: 8..<16), as: UTF8.self), "WAVEfmt ")
        func u32(_ o: Int) -> UInt32 { w.subdata(in: o..<o + 4).withUnsafeBytes { UInt32(littleEndian: $0.loadUnaligned(as: UInt32.self)) } }
        func u16(_ o: Int) -> UInt16 { w.subdata(in: o..<o + 2).withUnsafeBytes { UInt16(littleEndian: $0.loadUnaligned(as: UInt16.self)) } }
        XCTAssertEqual(u32(4), 36 + 32_000)
        XCTAssertEqual(u16(20), 1); XCTAssertEqual(u16(22), 1)  // PCM, mono
        XCTAssertEqual(u32(24), 16_000); XCTAssertEqual(u32(28), 32_000)
        XCTAssertEqual(u16(32), 2); XCTAssertEqual(u16(34), 16)
        XCTAssertEqual(String(decoding: w.subdata(in: 36..<40), as: UTF8.self), "data")
        XCTAssertEqual(u32(40), 32_000)
        XCTAssertEqual(w.suffix(32_000), pcm)
        // transcribe.php computes seconds as (bytes − 44) / 32000
        XCTAssertEqual(Double(w.count - 44) / 32_000, 1.0)
    }
}

final class TranslateStreamTests: XCTestCase {
    let khmer = "សួស្តី ពិភពលោក។"

    func bytes(_ s: String, trailer: String?) -> [UInt8] {
        var b = Array(s.utf8)
        if let t = trailer { b.append(0x1E); b += Array(t.utf8) }
        return b
    }

    func testAllAtOnce() {
        var p = TranslateStreamParser()
        _ = p.feed(bytes(khmer, trailer: #"{"ok":true}"#))
        XCTAssertEqual(p.finish(), .text(khmer))
    }

    func testByteByBytePartialsAreAlwaysValidPrefixes() {
        var p = TranslateStreamParser()
        p.emitEvery = 1
        var partials: [String] = []
        for b in bytes(khmer, trailer: #"{"ok":true}"#) { if let s = p.feed([b]) { partials.append(s) } }
        XCTAssertFalse(partials.isEmpty)
        for s in partials { XCTAssertTrue(Array(khmer.utf8).starts(with: Array(s.utf8)), "partial \(s) must be a byte prefix") }
        XCTAssertEqual(p.finish(), .text(khmer))
    }

    func testTrailerError() {
        var p = TranslateStreamParser()
        _ = p.feed(bytes("partial", trailer: #"{"ok":false,"error":"free_exhausted"}"#))
        XCTAssertEqual(p.finish(), .failed("free_exhausted"))
    }

    func testCutOffWithoutSeparator() {
        var p = TranslateStreamParser()
        _ = p.feed(bytes(khmer, trailer: nil))
        XCTAssertEqual(p.finish(), .failed("translation_cut_off"))
    }

    func testGarbageTrailer() {
        var p = TranslateStreamParser()
        _ = p.feed(bytes("x", trailer: "not json"))
        XCTAssertEqual(p.finish(), .failed("translate_failed"))
    }

    func testCompleteUTF8Prefix() {
        let d = Data("ក".utf8)                                 // 3 bytes
        XCTAssertNil(TranslateStreamParser.completeUTF8Prefix(d.prefix(2)))
        XCTAssertEqual(TranslateStreamParser.completeUTF8Prefix(Data("aក".utf8).prefix(3)), "a")
        XCTAssertEqual(TranslateStreamParser.completeUTF8Prefix(d), "ក")
    }

    func testBodyIsCapped() {
        var p = TranslateStreamParser()
        _ = p.feed([UInt8](repeating: 0x41, count: 70_000) + [0x1E] + Array(#"{"ok":true}"#.utf8))
        if case .text(let t) = p.finish() { XCTAssertEqual(t.count, TranslateStreamParser.maxBodyBytes) } else { XCTFail() }
    }
}

final class ApiTypesTests: XCTestCase {
    func testErrorFromBody() {
        let e = KLApiError.from(status: 402, body: Data(#"{"error":"free_exhausted","resetAt":1767225600}"#.utf8))
        XCTAssertEqual(e.code, "free_exhausted"); XCTAssertEqual(e.resetAt, 1_767_225_600); XCTAssertTrue(e.isFinal)
        let h = KLApiError.from(status: 500, body: Data("oops".utf8))
        XCTAssertEqual(h.code, "http_500"); XCTAssertFalse(h.isFinal)
    }

    func testFinalCodesNeverIncludeRetryable() {
        XCTAssertFalse(KLApiError(status: 0, code: "network", resetAt: 0).isFinal)
        XCTAssertFalse(KLApiError(status: 503, code: "provider_unavailable", resetAt: 0).isFinal)
        for c in ["free_exhausted", "limit_reached", "not_approved", "unauthorized"] {
            XCTAssertTrue(KLApiError(status: 402, code: c, resetAt: 0).isFinal)
        }
    }

    func testSpendIsFree() { XCTAssertEqual(KLSpend.mode, "free") }

    func testNormLang() {
        XCTAssertEqual(klNormLang("English"), "en")
        XCTAssertEqual(klNormLang("zh-Hans"), "zh")
        XCTAssertEqual(klNormLang("cmn"), "zh")
        XCTAssertEqual(klNormLang("khm"), "km")
        XCTAssertEqual(klNormLang(nil), "und")
        XCTAssertEqual(klNormLang("pt_BR"), "pt")
    }

    func testEndsPhrase() {
        XCTAssertTrue(klEndsPhrase("Hello."))
        XCTAssertTrue(klEndsPhrase("He said \"go!\""))
        XCTAssertTrue(klEndsPhrase("សួស្តី។"))
        XCTAssertFalse(klEndsPhrase("and then"))
    }

    func testSessionInfoDecodes() throws {
        let j = #"{"v":1,"simulated":false,"mode":"tv","stt":"whisper","translate":"server","tts":["azure","device"],"azure":{"region":"southeastasia","voiceFemale":"km-KH-SreymomNeural","voiceMale":"km-KH-PisethNeural"},"spellNumbers":true}"#
        let s = try JSONDecoder().decode(KLSessionInfo.self, from: Data(j.utf8))
        XCTAssertEqual(s.stt, "whisper"); XCTAssertEqual(s.tts, ["azure", "device"])
    }
}
