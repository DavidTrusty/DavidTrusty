// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// KhmerLive/AppModel.swift — target: KhmerLive (app) only.
//
// State of the one screen. Two capture routes, chosen by the iOS version:
//   • .direct    (iOS/iPadOS 27.2+)  ScreenCaptureKit inside the app — ScreenCaptureSource.swift
//   • .broadcast (iOS/iPadOS 17–27.1) ReplayKit Broadcast Upload Extension — SampleHandler.swift
// In both, the Khmer voice is played by the app (SpeechPlayer.swift).

import SwiftUI
import Combine

struct ShownLine: Identifiable {
    let id: Int
    let khmer: String
    let source: String
    let failed: Bool
    let note: String?
    var audioSkipped = false
}

@MainActor
final class AppModel: ObservableObject {
    enum Route { case direct, broadcast }

    @Published var loggedIn = KeychainStore.loadToken() != nil
    @Published var loginError: String?
    @Published var serverSimulated = false
    @Published var running = false
    @Published var state = "idle"                 // idle, listening, translating, no_sound, or a backend code
    @Published var resetAt = 0
    @Published var voice: SpeechPlayer.Engine = .none
    @Published var voiceResetAt = 0
    @Published var lines: [ShownLine] = []
    @Published var partial = ""                   // Khmer text of the sentence being translated (direct route)
    @Published var diagnostics = ""
    @Published var lastStopReason: String?

    let route: Route
    let api: KLApi?
    private var player: SpeechPlayer?
    private var feeder: CaptureFeeder?
    private var capture: AnyObject?               // ScreenCaptureSource (iOS 27+)
    private let observer = SharedBus.Observer()
    private var usageTimer: Timer?
    private var nextId = 0

    init() {
        // 27.2: first release in which excluding the app's own audio was reported to work.
        if #available(iOS 27.2, *) { route = .direct } else { route = .broadcast }
        api = KLApi()
        if let api { player = SpeechPlayer(api: api) }
        player?.onEngineChange = { [weak self] engine, reset in self?.voice = engine; self?.voiceResetAt = reset }
        player?.onSkipped = { [weak self] id in
            if let i = self?.lines.firstIndex(where: { $0.id == id }) { self?.lines[i].audioSkipped = true }
        }
        if route == .broadcast {
            observer.on(KLConfig.noteLine) { [weak self] in Task { @MainActor in self?.drainFromExtension() } }
            observer.on(KLConfig.noteStatus) { [weak self] in Task { @MainActor in self?.statusFromExtension() } }
        }
    }

    // ---- access code (typed once) ------------------------------------------------------------------
    func login(code: String) async {
        guard let api else { loginError = "KLServerURL is not set in Info.plist"; return }
        do {
            let (token, simulated) = try await api.login(code: code.trimmingCharacters(in: .whitespaces))
            guard KeychainStore.saveToken(token) else { loginError = "keychain"; return }
            serverSimulated = simulated
            loggedIn = true; loginError = nil
        } catch let e as KLApiError { loginError = e.code } catch { loginError = "network" }
    }

    func logout() { stop(); KeychainStore.deleteToken(); loggedIn = false }

    // ---- lines -------------------------------------------------------------------------------------
    private func show(_ l: KLLine) {
        let id = nextId; nextId += 1
        lines.append(ShownLine(id: id, khmer: l.khmer, source: l.source, failed: l.failed, note: l.note))
        if lines.count > 60 { lines.removeFirst(lines.count - 60) }     // on screen only; nothing is saved
        partial = ""
        if !l.failed, !l.khmer.isEmpty { player?.speak(id: id, l.khmer) }
    }

    private func setState(_ code: String, _ reset: Int) {
        state = code; resetAt = reset
        if ["free_exhausted", "limit_reached", "not_approved", "unauthorized", "stt_failed"].contains(code) { stop(keepState: true) }
    }

    /// Asks the server which engines this session may use; refuses on a simulated server.
    private func prepareVoice() async -> Bool {
        guard let api else { return false }
        do {
            let info = try await api.startSession()
            serverSimulated = info.simulated
            guard !info.simulated, info.stt == "whisper", info.translate == "server" else { state = "server_not_ready"; return false }
            player?.configure(allowed: info.tts, azureVoice: info.azure.voiceFemale)
            return true
        } catch let e as KLApiError { state = e.code; resetAt = e.resetAt; return false }
        catch { state = "network"; return false }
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
        let secs = await feeder?.pipeline.takeListenSeconds() ?? 0     // direct route; the extension reports its own
        if let f = feeder { diagnostics = "in: \(f.inputFormat) · sound \(f.soundBuffers) · silent \(f.silentBuffers)"; if f.looksBlocked, state == "listening" { state = "no_sound" } }
        if chars > 0 || secs > 0 { try? await api.reportUsage(listenSeconds: secs, azureTtsChars: chars) }
    }

    // ---- route A: ScreenCaptureKit in the app (iOS 27.2+) --------------------------------------------
    /// Must be called from the Start button's tap.
    func startDirect() {
        guard #available(iOS 27.0, *), let api, !running else { return }
        Task {
            guard await prepareVoice() else { return }
            player?.activateSession()
            let pipeline = Pipeline(api: api,
                emit: { [weak self] line in Task { @MainActor in self?.show(line) } },
                onState: { [weak self] code, reset in Task { @MainActor in self?.setState(code, reset) } },
                onPartial: { [weak self] text in Task { @MainActor in self?.partial = text } })
            let feeder = CaptureFeeder(pipeline: pipeline)
            self.feeder = feeder
            let source = ScreenCaptureSource()
            source.onAudio = { [feeder] buffer in feeder.feed(buffer) }       // on the capture queue
            source.onRunning = { [weak self] on, reason in
                guard let self else { return }
                if on { self.running = true; self.state = "listening"; self.lastStopReason = nil; self.startUsageTimer() }
                else { self.lastStopReason = reason; self.stop(keepState: self.state != "listening" && self.state != "translating") }
            }
            capture = source
            source.present()                      // Apple's picker; capture starts only if the person agrees
        }
    }

    // ---- route B: ReplayKit broadcast extension (iOS ≤ 27.1) -----------------------------------------
    /// Called when the screen appears / the app becomes active, BEFORE the person taps Apple's picker
    /// button: the audio session must already be playing when the app goes to the background.
    func armBroadcastRoute() {
        guard route == .broadcast, loggedIn else { return }
        player?.activateSession()
        player?.startKeepAlive()
        statusFromExtension()
    }

    /// Called when the app goes to the background: if no broadcast is running there is no reason to
    /// stay awake.
    func disarmIfIdle() {
        guard route == .broadcast, !running else { return }
        player?.deactivateSession()
    }

    private func statusFromExtension() {
        let s = SharedBus.readStatus()
        let was = running
        running = s.running
        diagnostics = "in: \(s.inputFormat) · sound \(s.nonSilentBuffers) · silent \(s.silentBuffers) · sent \(s.recordingsSent)"
        if s.running || s.state != "idle" { state = s.state; resetAt = s.resetAt }
        if s.running && !was {
            lines.removeAll()
            Task { if await prepareVoice() { startUsageTimer() } }
        }
        if !s.running && was { usageTimer?.invalidate(); Task { await reportUsage() } }
        drainFromExtension()
    }

    private func drainFromExtension() { for l in SharedBus.drain() { show(l) } }

    // ---- stop --------------------------------------------------------------------------------------
    func stop(keepState: Bool = false) {
        if route == .broadcast {
            SharedBus.notify(KLConfig.noteStop)   // the extension ends the broadcast; iOS shows its message
        } else {
            if #available(iOS 27.0, *) { (capture as? ScreenCaptureSource)?.stop() }
            capture = nil
            feeder?.finish()
            let p = feeder?.pipeline
            Task { await reportUsage(); await p?.stop(); await MainActor.run { self.feeder = nil } }
            player?.stopAll()
            player?.deactivateSession()
            usageTimer?.invalidate()
            running = false
        }
        if !keepState { state = "idle" }
        partial = ""
    }
}
