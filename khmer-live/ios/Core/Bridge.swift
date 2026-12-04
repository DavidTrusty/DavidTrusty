// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Core/Bridge.swift — targets: KhmerLive app, KhmerLiveCoreTests. Foundation only.
//
// The Swift half of the contract in app/src/native/bridge.ts (bridge version 1), without WebKit:
//   • `BridgeCall` decodes what the JavaScript shim posts: a JSON string {"m": method, "a": [args]};
//   • the JSON shapes the web app reads (NativeInfo, MediaStatus, SharedItem, UpdateInfo);
//   • `BridgeOrigin` decides whether a page may use the bridge (only the configured origin);
//   • `JS.literal` turns any Swift string into a safe JavaScript string literal for evaluateJavaScript;
//   • `BaseURL.normalize` cleans the address typed in the native Settings screen.
// Everything here is unit-tested in Tests/BridgeTests.swift.

import Foundation

// MARK: - calls from the web app

/// Every action the shim forwards to native code. Synchronous getters are answered by the shim
/// from its cache and never arrive here (see ios/README.md, "Bridge on iOS").
enum BridgeCall: Equatable {
    case setSession(token: String, serverUrl: String, settingsJson: String)
    case clearSession
    case startMedia(optionsJson: String)
    case stopMedia, pauseMedia, resumeMedia, skipMedia, replayMedia
    case releaseShare(id: String)
    case authenticate(id: String, titleKm: String)
    case checkUpdate, startUpdate
    case startMeetingService(titleKm: String)
    case stopMeetingService
    case keepScreenOn(Bool)
    case saveFile(name: String, mime: String, base64: String)
    case shareFile(name: String, mime: String, base64: String, textKm: String)
    case printHtml(html: String, jobName: String)
    /// The shim finished installing and asks for the current state (cache fill).
    case hello

    enum DecodeError: Error, Equatable { case notJSON, unknownMethod(String), badArguments(String) }

    /// Upper bound for one message (a file to save/share arrives base64-encoded in one message).
    static let maxMessageBytes = 40 * 1024 * 1024

    static func decode(_ body: Any) throws -> BridgeCall {
        guard let s = body as? String, s.utf8.count <= maxMessageBytes,
              let obj = try? JSONSerialization.jsonObject(with: Data(s.utf8)) as? [String: Any],
              let m = obj["m"] as? String else { throw DecodeError.notJSON }
        let a = obj["a"] as? [Any] ?? []
        func str(_ i: Int) throws -> String {
            guard i < a.count else { throw DecodeError.badArguments(m) }
            if let v = a[i] as? String { return v }
            if let v = a[i] as? NSNumber { return v.stringValue }
            throw DecodeError.badArguments(m)
        }
        switch m {
        case "hello": return .hello
        case "setSession": return .setSession(token: try str(0), serverUrl: try str(1), settingsJson: a.count > 2 ? try str(2) : "{}")
        case "clearSession": return .clearSession
        case "startMedia": return .startMedia(optionsJson: a.isEmpty ? "{}" : try str(0))
        case "stopMedia": return .stopMedia
        case "pauseMedia": return .pauseMedia
        case "resumeMedia": return .resumeMedia
        case "skipMedia": return .skipMedia
        case "replayMedia": return .replayMedia
        case "releaseShare": return .releaseShare(id: try str(0))
        case "authenticate": return .authenticate(id: try str(0), titleKm: a.count > 1 ? try str(1) : "")
        case "checkUpdate": return .checkUpdate
        case "startUpdate": return .startUpdate
        case "startMeetingService": return .startMeetingService(titleKm: a.isEmpty ? "" : try str(0))
        case "stopMeetingService": return .stopMeetingService
        case "keepScreenOn":
            guard let v = a.first else { throw DecodeError.badArguments(m) }
            if let b = v as? Bool { return .keepScreenOn(b) }
            if let n = v as? NSNumber { return .keepScreenOn(n.boolValue) }
            if let s = v as? String { return .keepScreenOn(s == "true" || s == "1") }
            throw DecodeError.badArguments(m)
        case "saveFile": return .saveFile(name: try str(0), mime: try str(1), base64: try str(2))
        case "shareFile": return .shareFile(name: try str(0), mime: try str(1), base64: try str(2), textKm: a.count > 3 ? try str(3) : "")
        case "printHtml": return .printHtml(html: try str(0), jobName: a.count > 1 ? try str(1) : "Khmer Live")
        default: throw DecodeError.unknownMethod(m)
        }
    }
}

// MARK: - JSON shapes read by the web app (bridge.ts)

/// bridge.ts types `platform` as 'android'; the iOS shell reports 'ios' (the TS type must accept it).
struct NativeInfo: Codable, Equatable {
    var platform = "ios"
    var versionName: String
    var versionCode: Int
    /// iOS major version (Android reports its API level here).
    var sdk: Int
    var bridge = 1
}

struct MediaStatus: Codable, Equatable {
    var running = false
    var paused = false
    var source = "playback"
    var lang = ""
    var lastKhmer = ""
    /// "" or a short code: unsupported_ios, unsupported_build, no_session, cancelled, no_sound,
    /// free_exhausted, limit_reached, not_approved, unauthorized, server_not_ready, network, …
    var error = ""
}

struct SharedItem: Codable, Equatable {
    var id: String
    var type: String            // "image" | "audio" | "text"
    var name: String
    var mime: String
    var size: Int
}

/// iOS cannot update a sideloaded app from inside itself: the state stays "idle" with no update.
struct UpdateInfo: Codable, Equatable {
    var current: Int
    var available: Int?
    var versionName: String?
    var notesKm = ""
    var notesEn = ""
    var state = "idle"
    var progress = 0
    var error = ""

    private enum K: String, CodingKey { case current, available, versionName, notesKm, notesEn, state, progress, error }
    init(current: Int) { self.current = current }
    init(from d: Decoder) throws {
        let c = try d.container(keyedBy: K.self)
        current = try c.decode(Int.self, forKey: .current)
        available = try c.decodeIfPresent(Int.self, forKey: .available)
        versionName = try c.decodeIfPresent(String.self, forKey: .versionName)
        notesKm = try c.decodeIfPresent(String.self, forKey: .notesKm) ?? ""
        notesEn = try c.decodeIfPresent(String.self, forKey: .notesEn) ?? ""
        state = try c.decodeIfPresent(String.self, forKey: .state) ?? "idle"
        progress = try c.decodeIfPresent(Int.self, forKey: .progress) ?? 0
        error = try c.decodeIfPresent(String.self, forKey: .error) ?? ""
    }
    /// bridge.ts types `available` and `versionName` as `… | null`: write explicit nulls.
    func encode(to e: Encoder) throws {
        var c = e.container(keyedBy: K.self)
        try c.encode(current, forKey: .current)
        if let available { try c.encode(available, forKey: .available) } else { try c.encodeNil(forKey: .available) }
        if let versionName { try c.encode(versionName, forKey: .versionName) } else { try c.encodeNil(forKey: .versionName) }
        try c.encode(notesKm, forKey: .notesKm); try c.encode(notesEn, forKey: .notesEn)
        try c.encode(state, forKey: .state); try c.encode(progress, forKey: .progress); try c.encode(error, forKey: .error)
    }
}

struct AuthResult: Codable, Equatable { var id: String; var ok: Bool; var error: String }

enum BridgeJSON {
    static func encode<T: Encodable>(_ v: T) -> String {
        let e = JSONEncoder()
        e.outputFormatting = [.sortedKeys]
        guard let d = try? e.encode(v) else { return "{}" }
        return String(decoding: d, as: UTF8.self)
    }
}

// MARK: - who may use the bridge

enum BridgeOrigin {
    /// "https://host[:port]" of a URL, lower-cased; nil for anything that is not http(s) with a host.
    static func origin(of url: URL?) -> String? {
        guard let url, let scheme = url.scheme?.lowercased(), scheme == "https" || scheme == "http",
              let host = url.host?.lowercased(), !host.isEmpty else { return nil }
        let defaultPort = scheme == "https" ? 443 : 80
        if let p = url.port, p != defaultPort { return "\(scheme)://\(host):\(p)" }
        return "\(scheme)://\(host)"
    }

    /// Same scheme, host and port as the configured base address.
    static func allows(_ url: URL?, base: URL) -> Bool {
        guard let a = origin(of: url), let b = origin(of: base) else { return false }
        return a == b
    }

    /// Components as WebKit reports them in WKSecurityOrigin (protocol, host, port 0 = default).
    static func allows(protocol p: String, host: String, port: Int, base: URL) -> Bool {
        var c = URLComponents(); c.scheme = p.lowercased(); c.host = host.lowercased()
        if port != 0 { c.port = port }
        return allows(c.url, base: base)
    }
}

// MARK: - JavaScript string literals

enum JS {
    /// A JavaScript string literal (with quotes) for any text, including quotes, backslashes,
    /// newlines, U+2028/U+2029 and Khmer. JSON is a subset of JavaScript once U+2028/9 are escaped.
    static func literal(_ s: String) -> String {
        guard let d = try? JSONSerialization.data(withJSONObject: [s]),
              var j = String(data: d, encoding: .utf8) else { return "\"\"" }
        j.removeFirst(); j.removeLast()                    // strip [ ]
        return j.replacingOccurrences(of: "\u{2028}", with: "\\u2028")
                .replacingOccurrences(of: "\u{2029}", with: "\\u2029")
    }
}

// MARK: - the address of the web app

enum BaseURL {
    static let productionDefault = "https://translate.chandyhack.com/"

    /// Accepts "translate.example.com", "https://x/y", "https://x/y/"; returns "https://x/y/".
    /// Only https is accepted (the PHP API refuses plain http too), except http://localhost and
    /// http://127.0.0.1 for a developer's own test server.
    static func normalize(_ raw: String) -> URL? {
        var s = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !s.isEmpty, !s.contains(" ") else { return nil }
        if s.contains("://") {
            guard s.lowercased().hasPrefix("http://") || s.lowercased().hasPrefix("https://") else { return nil }
        } else {
            s = "https://" + s
        }
        guard var c = URLComponents(string: s), let host = c.host, !host.isEmpty else { return nil }
        let scheme = (c.scheme ?? "").lowercased()
        let local = host == "localhost" || host == "127.0.0.1"
        guard scheme == "https" || (scheme == "http" && local) else { return nil }
        c.scheme = scheme
        c.host = host.lowercased()
        c.query = nil; c.fragment = nil; c.user = nil; c.password = nil
        if !c.path.hasSuffix("/") { c.path += "/" }
        return c.url
    }

    /// The web app hands over its server address in setSession. The device token may only go to
    /// the configured site, so the address must have the same origin as the base URL.
    static func sameSite(_ serverUrl: String, base: URL) -> URL? {
        guard let u = normalize(serverUrl), BridgeOrigin.allows(u, base: base) else { return nil }
        return u
    }
}

// MARK: - pushing shared files into the page

enum ShareChunks {
    /// Bytes per evaluateJavaScript call. A multiple of 3, so every chunk is base64 without padding
    /// except the last, and the shim can decode each chunk on its own and simply concatenate.
    static let size = 768 * 1024

    /// (offset, length) pairs covering `total` bytes.
    static func ranges(total: Int, chunk: Int = size) -> [(offset: Int, length: Int)] {
        precondition(chunk > 0 && chunk % 3 == 0, "chunk must be a positive multiple of 3")
        guard total > 0 else { return [] }
        return stride(from: 0, to: total, by: chunk).map { ($0, min(chunk, total - $0)) }
    }
}
