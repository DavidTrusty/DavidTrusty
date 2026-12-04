// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Core/ApiTypes.swift — targets: KhmerLive app, KhmerLiveCoreTests. Foundation only.
//
// Answers of the existing PHP backend (server-php/api) and the error rule shared by every caller:
// free_exhausted / limit_reached / not_approved / unauthorized stop the session and say so; nothing
// ever falls through to a paid service (project rule 9). The phone always asks for spending mode
// "free"; the server's own spending_mode is the ceiling.

import Foundation

enum KLSpend {
    /// Project rule 9. The iOS shell has no way to ask for anything else.
    static let mode = "free"
}

struct KLApiError: Error, Equatable, CustomStringConvertible {
    let status: Int
    /// Backend code (unauthorized, free_exhausted, limit_reached, not_approved, provider_unavailable,
    /// stt_failed, …) or "http_<status>" / "network" / "bad_reply".
    let code: String
    /// Unix seconds when a used-up free allowance returns (0 = unknown).
    let resetAt: Int

    var description: String { "\(code) (HTTP \(status))" }
    /// The session must stop and say so — never fall through to anything paid (rule 9).
    var isFinal: Bool { KLApiError.finalCodes.contains(code) }
    static let finalCodes: Set<String> = ["free_exhausted", "limit_reached", "not_approved", "unauthorized"]

    static func from(status: Int, body: Data) -> KLApiError {
        var code = "http_\(status)", reset = 0
        if let j = try? JSONSerialization.jsonObject(with: body) as? [String: Any] {
            if let e = j["error"] as? String, !e.isEmpty { code = e }
            if let r = j["resetAt"] as? NSNumber { reset = r.intValue }
        }
        return KLApiError(status: status, code: code, resetAt: reset)
    }
}

struct KLSessionInfo: Decodable {
    struct Azure: Decodable { let region: String; let voiceFemale: String; let voiceMale: String }
    let v: Int
    let simulated: Bool
    let mode: String
    let stt: String            // "whisper" | "azure" | "demo"
    let translate: String      // "server" | "demo"
    let tts: [String]          // permitted voice engines, best first
    let azure: Azure
    let spellNumbers: Bool
}

struct KLTranscript: Decodable {
    let text: String
    let language: String
    let provider: String?
    let remainingRequests: Int?
}

struct KLContextPair: Codable, Equatable { let src: String; let tgt: String }

/// One line produced by the media pipeline.
struct KLLine: Codable, Equatable {
    let seq: Int
    let source: String          // what was recognised (shown if the translation failed — rule 4)
    let lang: String
    let khmer: String           // empty when the translation failed
    let failed: Bool
    /// Why there is no Khmer text ("translate_failed", "stt_failed", "skipped", a backend code). nil = fine.
    let note: String?
}

/// Whisper-style services answer with an English language NAME ("english"); the backend passes it on.
/// Port of normLang() in app/src/core/languages.ts (short list; unknown values pass through).
func klNormLang(_ raw: String?) -> String {
    guard let raw, !raw.isEmpty else { return "und" }
    let c = raw.trimmingCharacters(in: .whitespaces).lowercased()
    let names = ["khmer": "km", "french": "fr", "english": "en", "chinese": "zh", "mandarin": "zh",
                 "vietnamese": "vi", "thai": "th", "japanese": "ja", "korean": "ko", "russian": "ru",
                 "german": "de", "spanish": "es", "cantonese": "yue"]
    if let n = names[c] { return n }
    let short = c.split(whereSeparator: { $0 == "-" || $0 == "_" }).first.map(String.init) ?? c
    if short == "cmn" { return "zh" }
    if short == "khm" { return "km" }
    return short
}

/// Same rule as the PWA: a phrase ends with sentence punctuation (incl. Khmer ។) and closing quotes.
func klEndsPhrase(_ text: String) -> Bool {
    text.trimmingCharacters(in: .whitespacesAndNewlines)
        .range(of: "[.!?。！？…។][\"'”’»)\\]]*$", options: .regularExpression) != nil
}
