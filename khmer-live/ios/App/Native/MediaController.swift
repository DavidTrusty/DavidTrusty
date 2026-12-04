// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// App/Native/MediaController.swift — target: KhmerLive.
//
// The bridge's media methods (startMedia, stopMedia, pause/resume/skip/replay, mediaStatus) for the
// section បកប្រែវីដេអូផ្ទាល់ — live translation of the video playing in another app:
//
//   other apps' sound (ScreenCaptureKit, iOS/iPadOS 27.2+) → Chunker → api/transcribe.php →
//   api/translate.php → Khmer voice (Azure via api/token.php, or a Khmer system voice if the device
//   has one) mixed over the video in the headphones; each line also goes to the web app as
//   MediaStatus.lastKhmer.
//
// Rules kept: TV mode, never confidential (everything the phone plays goes to the recognition
// provider while this runs); spending mode "free" and a final refusal stops everything (rule 9); a
// failed line shows the source text with ⚠ (rule 4); nothing is stored (rule 5); on a simulated
// server it refuses to start (rule 2: nothing simulated is presented as real).

import Foundation

@MainActor
final class MediaController {
    private(set) var status = MediaStatus()
    var onStatus: ((MediaStatus) -> Void)?

    private var api: KLApi?
    private var player: SpeechPlayer?
    private var feeder: CaptureFeeder?
    private var capture: AnyObject?
    private var usageTimer: Timer?
    private var lastSpoken = ""
    private var starting = false

    // MARK: session (from the web app's setSession / clearSession)

    func setSession(token: String, server: URL) {
        let a = KLApi(base: server, token: token)
        api = a
        let p = SpeechPlayer(api: a)
        p.onEngineChange = { _, _ in }
        player = p
    }

    func clearSession() {
        stop()
        api = nil; player = nil
    }

    // MARK: start / stop

    func start(optionsJson: String) {
        guard !status.running, !starting else { publish(); return }
        guard let api, let player else { fail("no_session"); return }
        let opts = (try? JSONSerialization.jsonObject(with: Data(optionsJson.utf8))) as? [String: Any]
        status = MediaStatus(running: false, paused: false, source: "playback",
                             lang: (opts?["lang"] as? String) ?? "", lastKhmer: "", error: "")
        #if KL_SCREEN_CAPTURE
        // 27.2: first release in which excluding the app's own audio was reported to work [R].
        guard #available(iOS 27.2, *) else { fail("unsupported_ios"); return }
        starting = true
        Task { await self.startCapture(api: api, player: player) }
        #else
        fail("unsupported_build")
        #endif
    }

    #if KL_SCREEN_CAPTURE
    @available(iOS 27.2, *)
    private func startCapture(api: KLApi, player: SpeechPlayer) async {
        defer { starting = false }
        // The server decides the engines; refuse anything that is not the real free recogniser.
        do {
            let info = try await api.startSession()
            guard !info.simulated, info.stt == "whisper", info.translate == "server" else { fail("server_not_ready"); return }
            player.configure(allowed: info.tts, azureVoice: info.azure.voiceFemale)
        } catch let e as KLApiError { fail(e.code); return }
        catch { fail("network"); return }

        player.activateSession()
        let pipeline = Pipeline(api: api,
            emit: { [weak self] line in Task { @MainActor in self?.show(line) } },
            onState: { [weak self] code, _ in Task { @MainActor in self?.pipelineState(code) } })
        let feeder = CaptureFeeder(pipeline: pipeline)
        self.feeder = feeder
        let source = ScreenCaptureSource()
        source.onAudio = { [feeder] buffer in feeder.feed(buffer) }        // on the capture queue
        source.onFinished = { [feeder] in feeder.finish() }
        source.onRunning = { [weak self] on, reason in
            guard let self else { return }
            if on {
                self.status.running = true; self.status.error = ""
                self.startUsageTimer(); self.publish()
            } else {
                self.tearDown(error: reason == "user_stopped" ? "" : reason)
            }
        }
        capture = source
        source.present()                                  // Apple's picker; nothing starts without consent
    }
    #endif

    func stop() { tearDown(error: "") }

    private func tearDown(error: String) {
        #if KL_SCREEN_CAPTURE
        if #available(iOS 27.0, *) { (capture as? ScreenCaptureSource)?.stop() }
        #endif
        capture = nil
        let p = feeder?.pipeline
        Task { await self.reportUsage(); await p?.stop() }
        feeder = nil
        usageTimer?.invalidate(); usageTimer = nil
        player?.stopAll()
        player?.deactivateSession()
        status.running = false; status.paused = false; status.error = error
        publish()
    }

    private func fail(_ code: String) {
        starting = false
        status.running = false; status.error = code
        publish()
    }

    // MARK: controls

    func pause() {
        guard status.running else { return }
        feeder?.paused.set(true); player?.stopAll()
        status.paused = true; publish()
    }

    func resume() {
        guard status.running else { return }
        feeder?.paused.set(false)
        status.paused = false; publish()
    }

    func skip() { player?.skipCurrent() }

    func replay() {
        guard !lastSpoken.isEmpty else { return }
        player?.speak(id: -1, lastSpoken)
    }

    // MARK: pipeline output

    private func show(_ l: KLLine) {
        if l.failed {
            // never silent (rule 4): what was heard, with a warning; or the reason if nothing was heard
            status.lastKhmer = "⚠ " + (l.source.isEmpty ? (l.note ?? "stt_failed") : l.source)
        } else if !l.khmer.isEmpty {
            status.lastKhmer = l.khmer
            if !status.paused { lastSpoken = l.khmer; player?.speak(id: l.seq, l.khmer) }
        }
        if l.lang != "und" { status.lang = l.lang }
        publish()
    }

    private func pipelineState(_ code: String) {
        if KLApiError.finalCodes.contains(code) || code == "stt_failed" {
            tearDown(error: code)                          // stop and say so; never fall through (rule 9)
        }
    }

    private func startUsageTimer() {
        usageTimer?.invalidate()
        usageTimer = Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { [weak self] _ in
            Task { @MainActor in await self?.reportUsage() }
        }
    }

    private func reportUsage() async {
        guard let api else { return }
        let chars = player?.takeAzureChars() ?? 0
        let secs = await feeder?.pipeline.takeListenSeconds() ?? 0
        if let f = feeder, status.running {
            let blocked = f.looksBlocked
            if blocked && status.error.isEmpty { status.error = "no_sound"; publish() }
            if !blocked && status.error == "no_sound" { status.error = ""; publish() }
        }
        if chars > 0 || secs > 0 { try? await api.reportUsage(listenSeconds: secs, azureTtsChars: chars) }
    }

    private func publish() { onStatus?(status) }
}
