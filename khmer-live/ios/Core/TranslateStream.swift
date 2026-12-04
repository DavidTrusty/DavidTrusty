// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Core/TranslateStream.swift — targets: KhmerLive app, KhmerLiveCoreTests. Foundation only.
//
// Reader for the answer of api/translate.php: the Khmer text is streamed as UTF-8, then one byte
// 0x1E (record separator), then a JSON trailer such as {"ok":true} or {"ok":false,"error":"…"}.
// Port of the stream handling of PhpTranslator (app/src/engine/phpProviders.ts).
//
// It works the same when the host buffers the response and every byte arrives at once, and it never
// emits a partial string that ends in the middle of a UTF-8 sequence (Khmer letters are 3 bytes).

import Foundation

struct TranslateStreamParser {
    enum Outcome: Equatable {
        case text(String)               // trailer said ok
        case failed(String)             // backend error code from the trailer, or a local reason
    }

    /// A translation of one recording is never this long; anything beyond is ignored.
    static let maxBodyBytes = 64_000

    private(set) var body = Data()
    private(set) var trailer = Data()
    private(set) var inTrailer = false
    private var sinceEmit = 0
    /// Bytes between two partial updates (keeps the main thread quiet).
    var emitEvery = 24

    init() {}

    /// Feeds bytes; returns the whole Khmer text so far when a new partial is worth showing.
    mutating func feed<S: Sequence>(_ bytes: S) -> String? where S.Element == UInt8 {
        var emitted: String?
        for b in bytes {
            if inTrailer { if trailer.count < 4_096 { trailer.append(b) }; continue }
            if b == 0x1E { inTrailer = true; continue }
            guard body.count < TranslateStreamParser.maxBodyBytes else { continue }
            body.append(b); sinceEmit += 1
            if sinceEmit >= emitEvery, let s = TranslateStreamParser.completeUTF8Prefix(body) {
                emitted = s; sinceEmit = 0
            }
        }
        return emitted
    }

    /// Call when the stream has ended.
    func finish() -> Outcome {
        guard inTrailer else { return .failed("translation_cut_off") }
        let t = (try? JSONSerialization.jsonObject(with: trailer)) as? [String: Any]
        guard (t?["ok"] as? Bool) == true else { return .failed((t?["error"] as? String) ?? "translate_failed") }
        let text = String(decoding: body, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        return .text(text)
    }

    /// The longest prefix of `d` that is complete UTF-8, decoded; nil when nothing is complete yet.
    static func completeUTF8Prefix(_ d: Data) -> String? {
        var end = d.count
        // walk back over at most 3 continuation bytes to the start of the last sequence
        var i = d.count - 1, back = 0
        while i >= 0 && back < 4 {
            let b = d[d.startIndex + i]
            if b & 0b1100_0000 != 0b1000_0000 {           // a lead byte or ASCII
                let need = b < 0x80 ? 1 : b >= 0xF0 ? 4 : b >= 0xE0 ? 3 : b >= 0xC0 ? 2 : 1
                if d.count - i < need { end = i }          // last sequence incomplete: cut before it
                break
            }
            i -= 1; back += 1
        }
        guard end > 0 else { return nil }
        return String(data: d.prefix(end), encoding: .utf8)
    }
}
