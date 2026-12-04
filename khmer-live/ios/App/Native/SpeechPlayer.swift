// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Native/SpeechPlayer.swift — target: KhmerLive. (Ported from the former ios-poc/; keep-alive removed, skip added.)
//
// Speaks Khmer lines one after another, in order, while another app's video keeps playing.
//
// WHY THIS VOICE CHOICE
//   The task offered three options. Chosen: the app fetches audio itself from Azure's text-to-speech
//   REST interface with the 10-minute token from api/token.php, and plays the returned MP3 with
//   AVAudioPlayer. Reasons:
//   1. It follows the project's existing rule: the phone talks to Azure directly with a short-lived
//      token; the subscription key stays in config.php; the PHP backend needs no new endpoint and
//      carries no audio (shared hosting, rule 13).
//   2. It needs no third-party binary. The Azure Speech SDK for iOS would add a large framework and
//      a package-manager step for one HTTP request; it can replace this file later if streaming
//      playback is wanted.
//   3. AVSpeechSynthesizer alone is not enough: to our knowledge iOS ships no Khmer voice. The code
//      still checks at run time and uses a Khmer system voice if one exists and the server allows
//      the "device" engine — as the second choice, exactly like the PWA's chain.
//   Order used = the order api/session.php returns ("azure" → "device"), then subtitles only.
//   A refused Azure token (free monthly characters used up) moves down the chain and says so; it
//   never retries on anything paid.
//
// AUDIO SESSION
//   Category .playback with .mixWithOthers: our voice is mixed with the video's sound instead of
//   pausing it. Optional .duckOthers lowers the video while the session is active.
//   With .playback (no microphone) AirPods stay in their normal high-quality mode — the hands-free
//   problem of the PWA does not arise because nothing records from a microphone.
//   Unverified on a device: all of it.

import AVFoundation

@MainActor
final class SpeechPlayer: NSObject, AVAudioPlayerDelegate, AVSpeechSynthesizerDelegate {
    enum Engine: String { case azure, device, none }

    private let api: KLApi
    private var engines: [Engine] = []
    private var voiceName = "km-KH-SreymomNeural"
    private var azureToken: (token: String, region: String, at: Date)?
    private var player: AVAudioPlayer?
    private let synth = AVSpeechSynthesizer()
    private var finish: CheckedContinuation<Void, Never>?
    private var queue: [(id: Int, text: String)] = []
    private var speaking = false
    private var azureChars = 0

    /// Set by the model: called when the voice engine changes ("azure" → "device" → "none") with the
    /// time a used-up allowance returns, and when a line's audio is skipped to catch up.
    var onEngineChange: ((Engine, Int) -> Void)?
    var onSkipped: ((Int) -> Void)?
    var duckVideo = false

    init(api: KLApi) {
        self.api = api
        super.init()
        synth.delegate = self
        NotificationCenter.default.addObserver(self, selector: #selector(interrupted(_:)),
                                               name: AVAudioSession.interruptionNotification, object: nil)
    }

    /// The Khmer system voice, if this iPhone has one (none known; checked, never assumed).
    static var deviceKhmerVoice: AVSpeechSynthesisVoice? {
        AVSpeechSynthesisVoice.speechVoices().first { $0.language.lowercased().hasPrefix("km") }
    }

    func configure(allowed: [String], azureVoice: String) {
        voiceName = azureVoice
        engines = allowed.compactMap { name -> Engine? in
            switch name {
            case "azure": return .azure
            case "device": return SpeechPlayer.deviceKhmerVoice != nil ? .device : nil
            default: return nil                     // "demo" is never spoken as if it were real
            }
        }
        onEngineChange?(engines.first ?? .none, 0)
    }

    // ---- audio session -----------------------------------------------------------------------------
    /// Playback category, mixed with the video's sound: no microphone is used, so AirPods stay on
    /// their high-quality (A2DP) route — Apple: "The system automatically routes to A2DP ports if you
    /// configure an app's audio session to use the ambient, soloAmbient, or playback categories."
    func activateSession() {
        let s = AVAudioSession.sharedInstance()
        do {
            try s.setCategory(.playback, mode: .default, options: duckVideo ? [.duckOthers] : [.mixWithOthers])
            try s.setActive(true)
        } catch { /* shown by the model as "no voice"; subtitles continue */ }
    }

    func deactivateSession() {
        try? AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])
    }

    @objc private func interrupted(_ n: Notification) {
        // A phone call or Siri took the audio. When it ends, take the session back and carry on.
        guard let raw = n.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,
              AVAudioSession.InterruptionType(rawValue: raw) == .ended else { return }
        activateSession()
    }

    // ---- speaking ----------------------------------------------------------------------------------
    func speak(id: Int, _ khmer: String) {
        queue.append((id, khmer))
        // Catch-up rule of TV mode (project rule 4): when far behind, the AUDIO of old lines may be
        // skipped — visibly — never the subtitles (they were already shown by the model).
        while queue.count > 4 { onSkipped?(queue.removeFirst().id) }
        guard !speaking else { return }
        speaking = true
        Task { await run() }
    }

    /// Stops the sentence being spoken now; the next one follows (bridge: skipMedia).
    func skipCurrent() {
        player?.stop(); synth.stopSpeaking(at: .immediate)
        finish?.resume(); finish = nil
    }

    /// Azure text-to-speech REST address and output format. Form of the address and the headers as
    /// shown in search snippets of Microsoft's "Text to speech REST API" page (learn.microsoft.com
    /// could not be opened from the environment this was written in) — project rule 6: confirm
    /// against that page before the first run. Never run against the live service.
    static func azureTtsURL(region: String) -> URL? {
        let safe = region.lowercased().filter { $0.isLetter || $0.isNumber }
        guard !safe.isEmpty else { return nil }
        return URL(string: "https://\(safe).tts.speech.microsoft.com/cognitiveservices/v1")
    }
    static let azureTtsOutputFormat = "audio-16khz-128kbitrate-mono-mp3"

    func stopAll() {
        queue.removeAll()
        player?.stop(); synth.stopSpeaking(at: .immediate)
        finish?.resume(); finish = nil
    }

    /// Characters sent to Azure since the last call — reported to api/usage.php so the server can
    /// count the free monthly allowance. Unicode scalars, so Khmer vowel signs are not under-counted.
    func takeAzureChars() -> Int { defer { azureChars = 0 }; return azureChars }

    private func run() async {
        while !queue.isEmpty {
            let item = queue.removeFirst()
            var spoken = false
            while !spoken, let engine = engines.first {
                switch engine {
                case .azure:
                    do { try await speakAzure(item.text); spoken = true }
                    catch let e as KLApiError where e.isFinal || e.code == "provider_unavailable" {
                        engines.removeFirst()                       // allowance used up: next engine
                        onEngineChange?(engines.first ?? .none, e.resetAt)
                    }
                    catch { spoken = true /* this sentence stays subtitle-only; try Azure again next time */ }
                case .device:
                    await speakDevice(item.text); spoken = true
                case .none:
                    spoken = true
                }
            }
        }
        speaking = false
    }

    private func speakAzure(_ text: String) async throws {
        if azureToken == nil || Date().timeIntervalSince(azureToken!.at) > 8 * 60 {
            let t = try await api.azureVoiceToken()                 // 10-minute token; reused for 8
            azureToken = (t.token, t.region, Date())
        }
        guard let tok = azureToken, let url = SpeechPlayer.azureTtsURL(region: tok.region) else { throw KLApiError(status: 0, code: "tts_config", resetAt: 0) }
        var r = URLRequest(url: url)
        r.httpMethod = "POST"
        r.timeoutInterval = 15
        // Headers as remembered from Microsoft's REST documentation — confirm before the first run.
        r.setValue("Bearer \(tok.token)", forHTTPHeaderField: "Authorization")   // never a subscription key (rule 1)
        r.setValue("application/ssml+xml", forHTTPHeaderField: "Content-Type")
        r.setValue(SpeechPlayer.azureTtsOutputFormat, forHTTPHeaderField: "X-Microsoft-OutputFormat")
        r.setValue("KhmerLive-iOS", forHTTPHeaderField: "User-Agent")
        r.httpBody = Data(SpeechPlayer.ssml(text, voice: voiceName).utf8)
        azureChars += text.unicodeScalars.count
        let (data, resp) = try await URLSession.shared.data(for: r)
        let status = (resp as? HTTPURLResponse)?.statusCode ?? 0
        if status == 401 { azureToken = nil }
        guard status == 200, !data.isEmpty else { throw KLApiError(status: status, code: "tts_failed", resetAt: 0) }
        let p = try AVAudioPlayer(data: data)
        p.delegate = self
        player = p
        await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
            finish = c
            if !p.play() { finish = nil; c.resume() }
        }
        player = nil
    }

    private func speakDevice(_ text: String) async {
        guard let voice = SpeechPlayer.deviceKhmerVoice else { return }
        let u = AVSpeechUtterance(string: text)
        u.voice = voice
        synth.usesApplicationAudioSession = true                    // keep our mix-with-others session
        await withCheckedContinuation { (c: CheckedContinuation<Void, Never>) in
            finish = c
            synth.speak(u)
        }
    }

    /// Same SSML as buildSsml() in app/src/core/providers/azure-tts.ts (rate 0 %).
    static func ssml(_ text: String, voice: String) -> String {
        let esc = text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;")
            .replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;").replacingOccurrences(of: "'", with: "&apos;")
        return "<speak version=\"1.0\" xmlns=\"http://www.w3.org/2001/10/synthesis\" xml:lang=\"km-KH\"><voice name=\"\(voice)\">\(esc)</voice></speak>"
    }

    // ---- delegates (called on the main thread) -----------------------------------------------------
    nonisolated func audioPlayerDidFinishPlaying(_ player: AVAudioPlayer, successfully flag: Bool) { Task { @MainActor in self.done() } }
    nonisolated func audioPlayerDecodeErrorDidOccur(_ player: AVAudioPlayer, error: Error?) { Task { @MainActor in self.done() } }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) { Task { @MainActor in self.done() } }
    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didCancel u: AVSpeechUtterance) { Task { @MainActor in self.done() } }
    private func done() { finish?.resume(); finish = nil }
}
