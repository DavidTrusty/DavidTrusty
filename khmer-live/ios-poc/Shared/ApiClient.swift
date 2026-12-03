// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// Shared/ApiClient.swift — target membership: app AND extension.
//
// Client of the existing PHP backend (khmer-live/server-php/api). Swift port of `Api`,
// `PhpTranslator`, `tokenSource` and the transcribe call in app/src/engine/phpProviders.ts.
// It sends the device token and nothing else that is secret; it holds no provider key.
// Every engine request states spending mode "free"; the server enforces its own ceiling anyway.

import Foundation

struct KLApiError: Error, CustomStringConvertible {
    let status: Int
    /// Backend code: unauthorized, free_exhausted, limit_reached, not_approved, provider_unavailable,
    /// stt_failed, too_many_attempts, https_required … or "http_<status>" / "network".
    let code: String
    /// Unix seconds when a used-up free allowance returns (0 = unknown).
    let resetAt: Int

    var description: String { "\(code) (HTTP \(status))" }
    /// The session must stop and say so — never fall through to anything paid (project rule 9).
    var isFinal: Bool { ["free_exhausted", "limit_reached", "not_approved", "unauthorized"].contains(code) }

    static func from(status: Int, body: Data) -> KLApiError {
        var code = "http_\(status)", reset = 0
        if let j = try? JSONSerialization.jsonObject(with: body) as? [String: Any] {
            if let e = j["error"] as? String { code = e }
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
    let tts: [String]          // permitted voice engines, best first: "azure", "device", "demo"
    let azure: Azure
    let spellNumbers: Bool
}

struct KLTranscript: Decodable {
    let text: String
    let language: String
    let provider: String?
    let remainingRequests: Int?
}

struct KLContextPair: Codable { let src: String; let tgt: String }

final class KLApi {
    private let base: URL
    private let session: URLSession
    private let token: () -> String?

    /// - Parameter token: read on every request, so a token saved by the app after the extension
    ///   started is picked up.
    init?(token: @escaping () -> String? = { KeychainStore.loadToken() }) {
        guard let b = KLConfig.serverBase else { return nil }
        base = b
        self.token = token
        // Ephemeral: no disk cache, no cookies — nothing that was heard or translated is stored on
        // the phone by the network layer (project rule 5), and memory stays small in the extension.
        let c = URLSessionConfiguration.ephemeral
        c.urlCache = nil
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        c.timeoutIntervalForRequest = 35
        c.httpMaximumConnectionsPerHost = 3
        c.waitsForConnectivity = false
        session = URLSession(configuration: c)
    }

    private func request(_ path: String, method: String, query: [URLQueryItem] = []) -> URLRequest {
        var comps = URLComponents(url: base.appendingPathComponent("api").appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { comps.queryItems = query }
        var r = URLRequest(url: comps.url!)
        r.httpMethod = method
        let t = token() ?? ""
        r.setValue("Bearer \(t)", forHTTPHeaderField: "Authorization")
        r.setValue(t, forHTTPHeaderField: "X-KL-Token")   // some shared hosts strip Authorization
        return r
    }

    private func send(_ r: URLRequest) async throws -> Data {
        let data: Data, resp: URLResponse
        do { (data, resp) = try await session.data(for: r) }
        catch { throw KLApiError(status: 0, code: "network", resetAt: 0) }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        guard status == 200 else { throw KLApiError.from(status: status, body: data) }
        return data
    }

    private func jsonBody(_ r: inout URLRequest, _ obj: [String: Any]) {
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        r.httpBody = try? JSONSerialization.data(withJSONObject: obj)
    }

    // ---- api/auth.php : access code → device token (public endpoint, no token yet) -----------------
    /// Returns (token, simulated).
    func login(code: String) async throws -> (String, Bool) {
        var r = request("auth.php", method: "POST")
        jsonBody(&r, ["code": code])
        let d = try await send(r)
        guard let j = try JSONSerialization.jsonObject(with: d) as? [String: Any], let t = j["token"] as? String
        else { throw KLApiError(status: 200, code: "bad_reply", resetAt: 0) }
        return (t, (j["simulated"] as? Bool) ?? false)
    }

    // ---- api/session.php : the SERVER decides the engines for this session -------------------------
    func startSession() async throws -> KLSessionInfo {
        let r = request("session.php", method: "GET",
                        query: [URLQueryItem(name: "mode", value: KLConfig.spend), URLQueryItem(name: "confidential", value: "0")])
        return try JSONDecoder().decode(KLSessionInfo.self, from: try await send(r))
    }

    // ---- api/transcribe.php : one short WAV → text + language ---------------------------------------
    func transcribe(wav: Data, languageHint: String?, previousWords: String) async throws -> KLTranscript {
        var r = request("transcribe.php", method: "POST")
        r.setValue("audio/wav", forHTTPHeaderField: "Content-Type")
        r.setValue(KLConfig.spend, forHTTPHeaderField: "X-KL-Spend")
        r.setValue("0", forHTTPHeaderField: "X-KL-Confidential")
        if let h = languageHint, h.range(of: "^[a-z]{2,3}$", options: .regularExpression) != nil { r.setValue(h, forHTTPHeaderField: "X-KL-Lang") }
        if !previousWords.isEmpty { r.setValue(Data(previousWords.utf8).base64EncodedString(), forHTTPHeaderField: "X-KL-Prompt") }
        r.httpBody = wav
        return try JSONDecoder().decode(KLTranscript.self, from: try await send(r))
    }

    // ---- api/translate.php : streamed Khmer text, then byte 0x1E, then a JSON trailer ---------------
    /// `onPartial` receives the whole Khmer text so far (for live subtitles). Works the same when the
    /// host buffers the response and everything arrives at once.
    func translate(text: String, srcLang: String, endOfPhrase: Bool, context: [KLContextPair],
                   onPartial: ((String) -> Void)? = nil) async throws -> String {
        var r = request("translate.php", method: "POST")
        let ctx = context.suffix(6).map { ["src": $0.src, "tgt": $0.tgt] }
        jsonBody(&r, ["text": text, "srcLang": srcLang, "tgtLang": "km", "mode": KLConfig.mode, "register": KLConfig.register,
                      "endOfPhrase": endOfPhrase, "context": ctx, "spend": KLConfig.spend, "confidential": false])
        let bytes: URLSession.AsyncBytes, resp: URLResponse
        do { (bytes, resp) = try await session.bytes(for: r) }
        catch { throw KLApiError(status: 0, code: "network", resetAt: 0) }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0

        var body = Data(), trailer = Data()
        var inTrailer = false, sinceEmit = 0
        do {
            for try await b in bytes {
                if inTrailer { trailer.append(b); continue }
                if b == 0x1E { inTrailer = true; continue }
                body.append(b); sinceEmit += 1
                // emit only on a complete UTF-8 sequence (Khmer letters are 3 bytes each)
                if status == 200, let onPartial, sinceEmit >= 24, let s = String(data: body, encoding: .utf8) { onPartial(s); sinceEmit = 0 }
                if body.count > 64_000 { break }   // a translation of one recording is never this long
            }
        } catch { throw KLApiError(status: status, code: "network", resetAt: 0) }

        guard status == 200 else { throw KLApiError.from(status: status, body: body) }
        guard inTrailer else { throw KLApiError(status: 200, code: "translation_cut_off", resetAt: 0) }
        let t = (try? JSONSerialization.jsonObject(with: trailer)) as? [String: Any]
        guard (t?["ok"] as? Bool) == true else {
            throw KLApiError(status: 200, code: (t?["error"] as? String) ?? "translate_failed", resetAt: 0)
        }
        return (String(data: body, encoding: .utf8) ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    }

    // ---- api/token.php : 10-minute Azure authorization token for the Khmer voice --------------------
    /// The Azure subscription key never leaves the server. Refused (402 free_exhausted) when the free
    /// monthly voice allowance is used up — the caller must then fall back, never retry elsewhere.
    func azureVoiceToken() async throws -> (token: String, region: String) {
        var r = request("token.php", method: "POST")
        jsonBody(&r, ["purpose": "tts", "mode": KLConfig.spend, "confidential": false])
        let d = try await send(r)
        guard let j = try JSONSerialization.jsonObject(with: d) as? [String: Any],
              let t = j["token"] as? String, let region = j["region"] as? String
        else { throw KLApiError(status: 200, code: "bad_reply", resetAt: 0) }
        return (t, region)
    }

    // ---- api/usage.php : what the phone used at Azure directly + listening time ---------------------
    /// The server counts the free monthly voice allowance from these reports, so they must be sent.
    func reportUsage(listenSeconds: Double, azureTtsChars: Int) async throws {
        var r = request("usage.php", method: "POST")
        jsonBody(&r, ["listenSeconds": listenSeconds, "azureSttSeconds": 0, "azureTtsChars": azureTtsChars])
        _ = try await send(r)
    }
}
