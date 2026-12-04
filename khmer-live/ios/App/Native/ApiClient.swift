// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Native/ApiClient.swift — target: KhmerLive.
//
// Client of the existing PHP backend (server-php/api), used only by the native media route.
// Swift port of the calls in app/src/engine/phpProviders.ts. It holds the DEVICE TOKEN the web app
// handed over with setSession — never a provider key (project rule 1) — in memory only.
// Every engine request asks for spending mode "free" (rule 9).

import Foundation

final class KLApi: @unchecked Sendable {
    private let base: URL                 // web app address, e.g. https://translate.chandyhack.com/
    private let token: String
    private let session: URLSession

    init(base: URL, token: String) {
        self.base = base
        self.token = token
        // Ephemeral: no disk cache, no cookies — nothing heard or translated is stored by the
        // network layer (rule 5).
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
        r.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        r.setValue(token, forHTTPHeaderField: "X-KL-Token")      // some shared hosts strip Authorization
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

    // api/session.php — the SERVER decides the engines (TV mode, not confidential).
    func startSession() async throws -> KLSessionInfo {
        let r = request("session.php", method: "GET",
                        query: [URLQueryItem(name: "mode", value: KLSpend.mode), URLQueryItem(name: "confidential", value: "0"),
                                URLQueryItem(name: "kind", value: "tv")])
        do { return try JSONDecoder().decode(KLSessionInfo.self, from: try await send(r)) }
        catch let e as KLApiError { throw e }
        catch { throw KLApiError(status: 200, code: "bad_reply", resetAt: 0) }
    }

    // api/transcribe.php — one short WAV → text + language.
    func transcribe(wav: Data, languageHint: String?, previousWords: String) async throws -> KLTranscript {
        var r = request("transcribe.php", method: "POST")
        r.setValue("audio/wav", forHTTPHeaderField: "Content-Type")
        r.setValue(KLSpend.mode, forHTTPHeaderField: "X-KL-Spend")
        r.setValue("0", forHTTPHeaderField: "X-KL-Confidential")
        if let h = languageHint, h.range(of: "^[a-z]{2,3}$", options: .regularExpression) != nil { r.setValue(h, forHTTPHeaderField: "X-KL-Lang") }
        if !previousWords.isEmpty { r.setValue(Data(previousWords.utf8).base64EncodedString(), forHTTPHeaderField: "X-KL-Prompt") }
        r.httpBody = wav
        do { return try JSONDecoder().decode(KLTranscript.self, from: try await send(r)) }
        catch let e as KLApiError { throw e }
        catch { throw KLApiError(status: 200, code: "bad_reply", resetAt: 0) }
    }

    // api/translate.php — streamed Khmer text, 0x1E, JSON trailer (Core/TranslateStream.swift).
    func translate(text: String, srcLang: String, endOfPhrase: Bool, context: [KLContextPair],
                   onPartial: ((String) -> Void)? = nil) async throws -> String {
        var r = request("translate.php", method: "POST")
        let ctx = context.suffix(6).map { ["src": $0.src, "tgt": $0.tgt] }
        jsonBody(&r, ["text": text, "srcLang": srcLang, "tgtLang": "km", "mode": "tv", "register": "everyday",
                      "endOfPhrase": endOfPhrase, "context": ctx, "spend": KLSpend.mode, "confidential": false])
        let bytes: URLSession.AsyncBytes, resp: URLResponse
        do { (bytes, resp) = try await session.bytes(for: r) }
        catch { throw KLApiError(status: 0, code: "network", resetAt: 0) }
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        var parser = TranslateStreamParser()
        var errorBody = Data()
        do {
            for try await b in bytes {
                if status != 200 { if errorBody.count < 4_096 { errorBody.append(b) }; continue }
                if let partial = parser.feed(CollectionOfOne(b)) { onPartial?(partial) }
            }
        } catch { throw KLApiError(status: status, code: "network", resetAt: 0) }
        guard status == 200 else { throw KLApiError.from(status: status, body: errorBody) }
        switch parser.finish() {
        case .text(let t): return t
        case .failed(let code): throw KLApiError(status: 200, code: code, resetAt: 0)
        }
    }

    // api/token.php — 10-minute Azure authorization token for the Khmer voice (never the key).
    func azureVoiceToken() async throws -> (token: String, region: String) {
        var r = request("token.php", method: "POST")
        jsonBody(&r, ["purpose": "tts", "mode": KLSpend.mode, "confidential": false])
        let d = try await send(r)
        guard let j = try? JSONSerialization.jsonObject(with: d) as? [String: Any],
              let t = j["token"] as? String, let region = j["region"] as? String
        else { throw KLApiError(status: 200, code: "bad_reply", resetAt: 0) }
        return (t, region)
    }

    // api/usage.php — listening time and Azure voice characters (the server counts allowances).
    func reportUsage(listenSeconds: Double, azureTtsChars: Int) async throws {
        var r = request("usage.php", method: "POST")
        jsonBody(&r, ["listenSeconds": listenSeconds, "azureSttSeconds": 0, "azureTtsChars": azureTtsChars])
        _ = try await send(r)
    }
}
