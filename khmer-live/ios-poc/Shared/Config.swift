// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// Shared/Config.swift — target membership: KhmerLive (app) AND KhmerLiveBroadcast (extension).

import Foundation

enum KLConfig {
    /// App Group shared by the app and the broadcast extension (Signing & Capabilities → App Groups).
    static let appGroup = "group.com.chandyhack.khmerlive"

    /// Keychain access group for the device token. On iOS an App Group id may be used as a keychain
    /// access group, which avoids hard-coding the team prefix. [from memory — confirm on first build]
    static let keychainGroup = appGroup
    static let keychainService = "com.chandyhack.khmerlive.device-token"

    /// Bundle id of the broadcast extension (RPSystemBroadcastPickerView.preferredExtension).
    static let broadcastExtensionBundleId = "com.chandyhack.khmerlive.broadcast"

    /// Folder of the PHP package, WITHOUT "/api". Read from Info.plist key `KLServerURL` of each
    /// target so that no address is compiled in. Example value: https://your-site.example/khmerlive
    static var serverBase: URL? {
        guard let s = Bundle.main.object(forInfoDictionaryKey: "KLServerURL") as? String,
              let u = URL(string: s.trimmingCharacters(in: CharacterSet(charactersIn: "/ "))),
              u.scheme == "https" else { return nil }
        return u
    }

    /// Project rule 9: FREE is the default and paid is never automatic. This proof of concept has no
    /// way to ask for anything else; the server's own `spending_mode` remains the ceiling.
    static let spend = "free"
    /// Other apps' video sound is public material: TV mode, not a confidential meeting.
    static let mode = "tv"
    static let register = "everyday"

    /// Azure text-to-speech REST endpoint. WRITTEN FROM MEMORY of Microsoft's "Text to speech REST
    /// API" page — learn.microsoft.com could not be opened from the environment this was written in.
    /// Project rule 6: confirm this URL, the headers in SpeechPlayer.swift and the output-format name
    /// in Microsoft's documentation BEFORE the first run. Never run against the live service.
    static func azureTtsURL(region: String) -> URL? {
        let safe = region.lowercased().filter { $0.isLetter || $0.isNumber }
        return URL(string: "https://\(safe).tts.speech.microsoft.com/cognitiveservices/v1")
    }
    static let azureTtsOutputFormat = "audio-24khz-48kbitrate-mono-mp3"

    // Darwin notification names (carry no payload; the data is in the App Group container).
    static let noteLine = "com.chandyhack.khmerlive.line"       // extension → app: new Khmer line(s)
    static let noteStatus = "com.chandyhack.khmerlive.status"   // extension → app: status changed
    static let noteStop = "com.chandyhack.khmerlive.stop"       // app → extension: please finish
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
